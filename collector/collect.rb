require "feedjira"
require "google/cloud/firestore"
require "digest"
require "time"
require "uri"
require "open-uri"
require "cgi"
require "logger"
require "dotenv/load"
require_relative "taxonomy"
require_relative "snapshot"

LOGGER = Logger.new($stdout)
PROJECT_ID = ENV.fetch("FIRESTORE_PROJECT_ID") { abort "Set FIRESTORE_PROJECT_ID in .env" }
firestore = Google::Cloud::Firestore.new(project_id: PROJECT_ID)

# Six original sources (Google Research updated to its direct RSS URL) plus
# 15 curated public feeds covering AI, cloud/infrastructure, security and software.
SOURCES = [
  { id: "github-blog", name: "GitHub Blog", url: "https://github.blog/feed/", category: "software-development" },
  { id: "cloudflare-blog", name: "Cloudflare Blog", url: "https://blog.cloudflare.com/rss/", category: "cloud-computing" },
  { id: "openai-news", name: "OpenAI News", url: "https://openai.com/news/rss.xml", category: "artificial-intelligence" },
  { id: "google-research", name: "Google Research", url: "https://research.google/blog/rss/", category: "artificial-intelligence" },
  { id: "krebsonsecurity", name: "Krebs on Security", url: "https://krebsonsecurity.com/feed/", category: "cybersecurity" },
  { id: "aws-news", name: "AWS News Blog", url: "https://aws.amazon.com/blogs/aws/feed/", category: "cloud-computing" },
  # AI & research (4)
  { id: "google-deepmind", name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", category: "artificial-intelligence" },
  { id: "huggingface", name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml", category: "artificial-intelligence" },
  { id: "aws-machine-learning", name: "AWS Machine Learning Blog", url: "https://aws.amazon.com/blogs/machine-learning/feed/", category: "artificial-intelligence" },
  { id: "nvidia-blog", name: "NVIDIA Blog", url: "https://blogs.nvidia.com/feed/", category: "artificial-intelligence" },
  # Cloud & infrastructure (4)
  { id: "azure-blog", name: "Microsoft Azure Blog", url: "https://azure.microsoft.com/en-us/blog/feed/", category: "cloud-computing" },
  { id: "google-cloud-blog", name: "Google Cloud Blog", url: "https://cloudblog.withgoogle.com/rss/", category: "cloud-computing" },
  { id: "kubernetes", name: "Kubernetes Blog", url: "https://kubernetes.io/feed.xml", category: "infrastructure" },
  { id: "cncf", name: "CNCF Blog", url: "https://www.cncf.io/feed/", category: "infrastructure" },
  # Cybersecurity (4)
  { id: "microsoft-security", name: "Microsoft Security Blog", url: "https://www.microsoft.com/en-us/security/blog/feed/", category: "cybersecurity" },
  { id: "cisco-talos", name: "Cisco Talos", url: "https://blog.talosintelligence.com/rss/", category: "cybersecurity" },
  { id: "unit42", name: "Unit 42", url: "https://unit42.paloaltonetworks.com/feed/", category: "cybersecurity" },
  { id: "cisa-advisories", name: "CISA Advisories", url: "https://www.cisa.gov/cybersecurity-advisories/all.xml", category: "cybersecurity" },
  # Software engineering (3)
  { id: "rust-blog", name: "Rust Blog", url: "https://blog.rust-lang.org/feed.xml", category: "software-development" },
  { id: "stackoverflow-blog", name: "Stack Overflow Blog", url: "https://stackoverflow.blog/feed/", category: "software-development" },
  { id: "meta-engineering", name: "Meta Engineering", url: "https://engineering.fb.com/feed/", category: "software-development" }
].freeze

RETENTION_DAYS = 90
WINDOW_30D = 30 * 86_400
WINDOW_14D = 14 * 86_400
WINDOW_7D = 7 * 86_400
BATCH_LIMIT = 400

def parse_published(entry)
  value = entry.respond_to?(:published) ? entry.published : nil
  value = entry.respond_to?(:updated) ? entry.updated : nil if value.nil? || value.to_s.strip.empty?
  return nil if value.nil? || value.to_s.strip.empty?
  parsed = value.is_a?(Time) ? value : Time.parse(value.to_s)
  parsed.utc
rescue ArgumentError, TypeError
  nil
end

def clean_text(value)
  text = value.to_s
  text = text.gsub(/<(script|style)[^>]*>.*?<\/\1>/im, " ")
  text = text.gsub(/<[^>]*>/, " ")
  text = CGI.unescapeHTML(text)
  text.gsub(/\s+/, " ").strip[0, 300]
end

def commit_writes(firestore, writes)
  writes.each_slice(BATCH_LIMIT) do |slice|
    firestore.batch do |batch|
      slice.each { |ref, data| batch.set(ref, data, merge: true) }
    end
  end
end

now = Time.now.utc
writes = []
total = 0

SOURCES.each do |source|
  begin
    LOGGER.info("Fetching #{source[:name]}: #{source[:url]}")
    response = URI.open(
      source[:url],
      "User-Agent" => "TrendScopeBot/0.1 (+RSS reader)",
      open_timeout: 10,
      read_timeout: 20
    )
    feed = Feedjira.parse(response.read)
    writes << [firestore.doc("sources/#{source[:id]}"), {
      name: source[:name], url: source[:url], category: source[:category],
      active: true, lastFetchedAt: now
    }]

    feed.entries.first(40).each do |entry|
      link = entry.url.to_s.strip
      next if link.empty?

      published = parse_published(entry)
      unless published
        LOGGER.warn("Skipping entry without a usable date: #{link}")
        next
      end
      next if published > now + 86_400 # ignore bogus future dates

      article_id = Digest::SHA256.hexdigest(link)
      title = clean_text(entry.title)
      description = clean_text(entry.respond_to?(:summary) ? entry.summary : "")
      combined = "#{title} #{description}"
      category = RadarTaxonomy.category_for(combined, source[:category])
      techs = RadarTaxonomy.technologies_for(combined)

      writes << [firestore.doc("articles/#{article_id}"), {
        title: title, url: link, sourceId: source[:id],
        sourceName: source[:name], description: description,
        publishedAt: published, collectedAt: now,
        language: "en", category: category,
        technologies: techs, status: "published"
      }]
      total += 1
    end
    LOGGER.info("Processed #{source[:name]}")
  rescue => e
    LOGGER.error("Source failed #{source[:name]}: #{e.class}: #{e.message}")
  end
end

# Keep the technology directory in sync with the single shared taxonomy.
RadarTaxonomy::TECHNOLOGIES.each do |tech|
  writes << [firestore.doc("technologies/#{tech.fetch('id')}"), {
    name: tech.fetch("name"), category: tech.fetch("category"),
    description: tech.fetch("description", ""), updatedAt: now
  }]
end

commit_writes(firestore, writes)
LOGGER.info("Collection complete. Articles processed: #{total}")

# Compute windowed trend signals server-side from recent published articles.
recent = []
recent_loaded = false
begin
  firestore.col("articles").where("publishedAt", ">=", now - WINDOW_30D).get do |doc|
    recent << doc.data
  end
  recent_loaded = true

  counts_30d = Hash.new(0)
  counts_7d = Hash.new(0)
  counts_previous_7d = Hash.new(0)
  last_seen = {}

  recent.each do |data|
    published = data[:publishedAt] || data["publishedAt"]
    next unless published.is_a?(Time)
    age = now - published
    next if age.negative?

    tags = data[:technologies] || data["technologies"] || []
    tags.each do |name|
      counts_30d[name] += 1
      if age <= WINDOW_7D
        counts_7d[name] += 1
      elsif age <= WINDOW_14D
        counts_previous_7d[name] += 1
      end
      last_seen[name] = published if last_seen[name].nil? || published > last_seen[name]
    end
  end

  signal_writes = []
  RadarTaxonomy::TECHNOLOGIES.each do |tech|
    name = tech.fetch("name")
    next if counts_30d[name].zero?

    signal_writes << [firestore.doc("trendSignals/#{tech.fetch('id')}"), {
      name: name,
      category: tech.fetch("category"),
      description: tech.fetch("description", ""),
      mentionCount30d: counts_30d[name],
      mentionCount7d: counts_7d[name],
      previous7dCount: counts_previous_7d[name],
      velocity: counts_7d[name] - counts_previous_7d[name],
      lastSeenAt: last_seen[name],
      updatedAt: now
    }]
  end
  commit_writes(firestore, signal_writes)
  LOGGER.info("Trend signals updated: #{signal_writes.length}")
rescue => e
  LOGGER.error("Trend signal computation failed: #{e.class}: #{e.message}")
end

# Write static snapshot used as crawlable fallback and for topic pages.
if recent_loaded
  begin
    result = RadarSnapshot.sync(
      root: RadarTaxonomy::ROOT,
      articles: recent,
      now: now,
      taxonomy: RadarTaxonomy
    )
    LOGGER.info("Radar snapshot synced: #{result[:written].length} written, #{result[:removed].length} removed")
  rescue => e
    LOGGER.error("Radar snapshot sync failed: #{e.class}: #{e.message}")
  end
end

# Bound collection growth by removing articles older than the retention window.
begin
  stale = []
  firestore.col("articles").where("publishedAt", "<", now - RETENTION_DAYS * 86_400).get do |doc|
    stale << doc
  end
  stale.each_slice(BATCH_LIMIT) do |slice|
    firestore.batch do |batch|
      slice.each { |doc| batch.delete(doc) }
    end
  end
  LOGGER.info("Archived old articles removed: #{stale.length}") if stale.any?
rescue => e
  LOGGER.error("Retention cleanup failed: #{e.class}: #{e.message}")
end
