require "minitest/autorun"
require_relative "taxonomy"

class TaxonomyTest < Minitest::Test
  def test_ai_keyword_does_not_match_inside_words
    assert_equal "software-development", RadarTaxonomy.category_for("Developers said email maintains data", "software-development")
    refute_includes RadarTaxonomy.technologies_for("Developers said email maintains data"), "Artificial Intelligence"
  end

  def test_category_classification_uses_word_boundaries
    assert_equal "artificial-intelligence", RadarTaxonomy.category_for("OpenAI launches a new AI model", "software-development")
    assert_equal "cybersecurity", RadarTaxonomy.category_for("Critical vulnerability and ransomware campaign", "software-development")
    assert_equal "infrastructure", RadarTaxonomy.category_for("Kubernetes and Docker containers", "cloud-computing")
  end

  def test_fallback_to_source_category
    assert_equal "data-science", RadarTaxonomy.category_for("Something entirely unrelated", "data-science")
  end

  def test_technologies_return_canonical_names
    tags = RadarTaxonomy.technologies_for("Anthropic Claude and LLM research with Kubernetes")
    assert_includes tags, "Large Language Models"
    assert_includes tags, "Kubernetes"
  end

  def test_generic_category_words_are_not_technology_tags
    tags = RadarTaxonomy.technologies_for("Security developer infrastructure open source")
    refute_includes tags, "Security"
    refute_includes tags, "Developer"
    refute_includes tags, "Infrastructure"
  end

  def test_taxonomy_ids_match_categories
    category_ids = RadarTaxonomy.category_ids
    RadarTaxonomy::TECHNOLOGIES.each do |tech|
      assert_includes category_ids, tech.fetch("category"), "Unknown category for #{tech.fetch('name')}"
    end
  end
end
