#include "Results.hpp"

namespace margelo::nitro::fff {
namespace {

const char* text(const char* value) { return value ? value : ""; }

std::optional<Location> location(const FffLocation& l) {
  if (!l.tag) return {};
  Location out;
  out.line = l.line;
  if (l.tag >= 2) out.col = l.col;
  if (l.tag == 3) {
    out.endLine = l.end_line;
    out.endCol = l.end_col;
  }
  return out;
}

template <typename Out, typename In>
void metadata(Out& out, const In& item) {
  out.relativePath = text(item.relative_path);
  out.gitStatus = text(item.git_status);
  out.size = item.size;
  out.modified = item.modified;
  out.accessFrecencyScore = item.access_frecency_score;
  out.modificationFrecencyScore = item.modification_frecency_score;
  out.totalFrecencyScore = item.total_frecency_score;
  out.isBinary = item.is_binary;
}

template <typename Out, typename In, typename Convert>
void ranked(Out& out, const In& page, Convert convert) {
  out.totalMatched = page.total_matched;
  out.items.reserve(page.count);
  out.scores.reserve(page.count);
  for (uint32_t i = 0; i < page.count; ++i) {
    convert(out.items.emplace_back(), page.items[i]);
    const auto& s = page.scores[i];
    out.scores.emplace_back(s.total, s.base_score, s.filename_bonus, s.special_filename_bonus, s.frecency_boost,
                            s.distance_penalty, s.current_file_penalty, s.combo_match_boost,
                            s.path_alignment_bonus, s.exact_match, text(s.match_type));
  }
}

void context(std::vector<std::string>& lines, char** values, uint32_t count) {
  lines.reserve(count);
  for (uint32_t i = 0; i < count; ++i) lines.emplace_back(text(values[i]));
}

}  // namespace

SearchResult files(FffResult* raw) {
  auto page = take<FffSearchResult, fff_free_search_result>(raw);
  SearchResult out;
  out.totalFiles = page->total_files;
  out.location = location(page->location);
  ranked(out, *page, [](FileItem& file, const FffFileItem& item) {
    metadata(file, item);
    file.fileName = text(item.file_name);
  });
  return out;
}

DirSearchResult directories(FffResult* raw) {
  auto page = take<FffDirSearchResult, fff_free_dir_search_result>(raw);
  DirSearchResult out;
  out.totalDirs = page->total_dirs;
  ranked(out, *page, [](DirItem& dir, const FffDirItem& item) {
    dir.relativePath = text(item.relative_path);
    dir.dirName = text(item.dir_name);
    dir.maxAccessFrecency = item.max_access_frecency;
  });
  return out;
}

MixedSearchResult mixed(FffResult* raw) {
  auto page = take<FffMixedSearchResult, fff_free_mixed_search_result>(raw);
  MixedSearchResult out;
  out.totalFiles = page->total_files;
  out.totalDirs = page->total_dirs;
  out.location = location(page->location);
  ranked(out, *page, [](MixedItem& row, const FffMixedItem& item) {
    if (item.item_type == 1) {
      row.directory.emplace(text(item.relative_path), text(item.display_name), item.access_frecency_score);
    } else {
      metadata(row.file.emplace(), item);
      row.file->fileName = text(item.display_name);
    }
  });
  return out;
}

GrepResult matches(FffResult* raw) {
  auto page = take<FffGrepResult, fff_free_grep_result>(raw);
  GrepResult out;
  out.totalMatched = page->total_matched;
  out.totalFiles = page->total_files;
  out.totalFilesSearched = page->total_files_searched;
  out.filteredFileCount = page->filtered_file_count;
  if (page->next_file_offset) out.nextCursor = page->next_file_offset;
  if (page->regex_fallback_error) out.regexFallbackError = page->regex_fallback_error;
  out.items.reserve(page->count);
  for (uint32_t i = 0; i < page->count; ++i) {
    const auto& m = page->items[i];
    auto& row = out.items.emplace_back();
    metadata(row, m);
    row.fileName = text(m.file_name);
    row.lineNumber = m.line_number;
    row.col = m.col;
    row.byteOffset = m.byte_offset;
    row.lineContent = text(m.line_content);
    row.isDefinition = m.is_definition;
    if (m.has_fuzzy_score) row.fuzzyScore = m.fuzzy_score;
    row.matchRanges.reserve(m.match_ranges_count);
    for (uint32_t j = 0; j < m.match_ranges_count; ++j)
      row.matchRanges.emplace_back(m.match_ranges[j].start, m.match_ranges[j].end);
    context(row.contextBefore, m.context_before, m.context_before_count);
    context(row.contextAfter, m.context_after, m.context_after_count);
  }
  return out;
}

}  // namespace margelo::nitro::fff
