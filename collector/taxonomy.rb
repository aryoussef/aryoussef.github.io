require "yaml"
require "pathname"

# Loads the single shared taxonomy used by the collector and the website.
module RadarTaxonomy
  ROOT = Pathname.new(__dir__).parent
  DATA = YAML.load_file(ROOT.join("_data", "taxonomy.yml"))

  CATEGORIES = DATA.fetch("categories")
  TECHNOLOGIES = DATA.fetch("technologies")

  # Word-boundary matching avoids false positives like "ai" in "said" or "email".
  def self.pattern(terms)
    escaped = terms.map { |term| Regexp.escape(term.downcase) }.sort_by { |term| -term.length }
    Regexp.new("\\b(?:#{escaped.join('|')})\\b", Regexp::IGNORECASE)
  end

  CATEGORY_PATTERNS = CATEGORIES.to_h { |c| [c.fetch("id"), pattern(c.fetch("keywords", []))] }
  TECHNOLOGY_PATTERNS = TECHNOLOGIES.map do |tech|
    terms = [tech.fetch("name").downcase, *tech.fetch("aliases", [])].uniq
    [tech, pattern(terms)]
  end

  def self.category_ids
    CATEGORIES.map { |c| c.fetch("id") }
  end

  def self.category_for(text, fallback = "software-development")
    normalized = text.to_s.downcase
    scores = CATEGORY_PATTERNS.transform_values { |rx| normalized.scan(rx).length }
    best, score = scores.max_by { |_id, count| count }
    score.to_i.positive? ? best : fallback
  end

  def self.technologies_for(text)
    normalized = text.to_s.downcase
    TECHNOLOGY_PATTERNS.filter_map do |tech, rx|
      tech.fetch("name") if normalized.match?(rx)
    end.first(12)
  end
end
