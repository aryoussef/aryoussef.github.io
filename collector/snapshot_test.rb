require "fileutils"
require "minitest/autorun"
require "tmpdir"
require "yaml"
require_relative "snapshot"

class SnapshotTest < Minitest::Test
  NOW = Time.utc(2026, 12, 24, 12, 0, 0)

  def article(url:, title:, published:, technologies:, category: "infrastructure", description: "Example description.", source: "Example Source")
    {
      title: title,
      url: url,
      sourceName: source,
      description: description,
      publishedAt: published,
      category: category,
      technologies: technologies
    }
  end

  def sample_articles
    long_description = "Kubernetes coverage " + ("with a lot of detail " * 12)
    [
      article(url: "https://example.com/k8s-1", title: "Kubernetes 1.35 release", published: NOW - 1 * 86_400, technologies: ["Kubernetes", "Docker"]),
      article(url: "https://example.com/k8s-2", title: "Kubernetes security {{ patch }}", published: NOW - 2 * 86_400, technologies: ["Kubernetes"]),
      article(url: "https://example.com/k8s-3", title: "Kubernetes at the edge", published: NOW - 10 * 86_400, technologies: ["Kubernetes"], description: long_description),
      article(url: "https://example.com/k8s-4", title: "Kubernetes <script>alert(1)</script>", published: NOW - 20 * 86_400, technologies: ["Kubernetes"]),
      article(url: "https://example.com/python-1", title: "Python release", published: NOW - 3 * 86_400, technologies: ["Python"], category: "software-development"),
      # Ignored: wrong URL scheme, stale date, future date.
      article(url: "javascript:alert(1)", title: "Bad URL", published: NOW - 86_400, technologies: ["Kubernetes"]),
      article(url: "https://example.com/old", title: "Old article", published: NOW - 45 * 86_400, technologies: ["Kubernetes"]),
      article(url: "https://example.com/future", title: "Future article", published: NOW + 3_600, technologies: ["Kubernetes"])
    ]
  end

  def test_build_computes_counts_and_filters_articles
    snapshot = RadarSnapshot.build(articles: sample_articles, now: NOW)
    k8s = snapshot["technologies"].find { |tech| tech["id"] == "kubernetes" }
    docker = snapshot["technologies"].find { |tech| tech["id"] == "docker" }

    assert_equal 5, snapshot["article_count_30d"]
    assert_equal 4, k8s["mention_count_30d"]
    assert_equal 2, k8s["mention_count_7d"]
    assert_equal 1, k8s["previous_7d_count"]
    assert_equal 1, k8s["velocity"]
    assert_equal 4, k8s["recent_articles"].length
    assert_equal "Kubernetes 1.35 release", k8s["recent_articles"].first["title"]
    assert_equal "/radar/technologies/kubernetes/", k8s["page_url"]
    assert_nil docker["page_url"]
    assert_operator k8s["recent_articles"][2]["excerpt"].length, :<=, RadarSnapshot::EXCERPT_LIMIT
    refute_includes snapshot["latest_articles"].map { |article| article["url"] }, "https://example.com/old"
    refute_includes snapshot["latest_articles"].map { |article| article["url"] }, "javascript:alert(1)"
    assert_equal "Kubernetes", snapshot["trending"].first["name"]
    assert_equal "+1 vs prior week", snapshot["trending"].first["velocity_label"]
  end

  def test_trending_sorted_by_mentions
    snapshot = RadarSnapshot.build(articles: sample_articles, now: NOW)
    assert_equal "Kubernetes", snapshot["trending"].first["name"]
    assert_equal 4, snapshot["trending"].first["mention_count_30d"]
    assert_equal "/radar/technologies/kubernetes/", snapshot["trending"].first["page_url"]
  end

  def test_render_topic_page_front_matter_and_escaping
    snapshot = RadarSnapshot.build(articles: sample_articles, now: NOW)
    k8s = snapshot["technologies"].find { |tech| tech["id"] == "kubernetes" }
    page = RadarSnapshot.render_topic_page(k8s, snapshot)

    assert_match(/\A---\n/, page)
    assert_includes page, "layout: radar-topic"
    assert_includes page, "radar_topic: true"
    assert_includes page, "title: Kubernetes news and trend signals — Tech radar"
    assert_includes page, RadarSnapshot::GENERATED_MARKER
    assert_includes page, "{% raw %}"
    assert_includes page, "Kubernetes articles"
    assert_includes page, "https://example.com/k8s-1"
    assert_includes page, "&#123;{ patch }}"
    assert_includes page, "&lt;script&gt;alert(1)&lt;/script&gt;"
    refute_includes page, "{{ patch }}"
    refute_includes page, "<script>alert(1)</script>"
    assert_includes page, "Filter live radar"
    assert_includes page, "/radar/?tech=Kubernetes"
  end

  def test_sync_writes_snapshot_and_pages_and_is_idempotent
    Dir.mktmpdir do |root|
      first = RadarSnapshot.sync(root: root, articles: sample_articles, now: NOW)
      assert_includes first[:written], "_data/radar_snapshot.yml"
      assert_includes first[:written], "radar/technologies/kubernetes/index.html"
      refute_includes first[:written], "radar/technologies/docker/index.html"

      data_path = File.join(root, "_data/radar_snapshot.yml")
      page_path = File.join(root, "radar/technologies/kubernetes/index.html")
      assert File.file?(data_path)
      assert File.file?(page_path)
      data = YAML.unsafe_load_file(data_path)
      assert_equal "2026-12-23T12:00:00Z", data["coverage_through"]
      assert_equal 4, data["technologies"].find { |tech| tech["id"] == "kubernetes" }["mention_count_30d"]

      second = RadarSnapshot.sync(root: root, articles: sample_articles, now: NOW)
      assert_empty second[:written]
      assert_empty second[:removed]

      # A page below the threshold does not exist, and stale generated pages are removed.
      later = NOW + 30 * 86_400
      third = RadarSnapshot.sync(root: root, articles: sample_articles, now: later)
      assert_equal ["_data/radar_snapshot.yml"], third[:written]
      assert_includes third[:removed], "radar/technologies/kubernetes/index.html"
      refute File.exist?(page_path)
    end
  end

  def test_sync_preserves_foreign_files_but_removes_stale_generated_pages
    Dir.mktmpdir do |root|
      RadarSnapshot.sync(root: root, articles: sample_articles, now: NOW)
      foreign = File.join(root, "radar/technologies/foreign/index.html")
      FileUtils.mkdir_p(File.dirname(foreign))
      File.write(foreign, "<html>Hand written page</html>")

      later = NOW + 30 * 86_400
      result = RadarSnapshot.sync(root: root, articles: sample_articles, now: later)
      assert_includes result[:removed], "radar/technologies/kubernetes/index.html"
      assert File.file?(foreign)
    end
  end
end
