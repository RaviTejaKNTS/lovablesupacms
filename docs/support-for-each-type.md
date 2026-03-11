# Support Matrix

This document is the working source for what TheSupaPress must support across articles, authors, categories, and tags.

Status meanings:

- `Supported`: implemented end-to-end enough for normal usage
- `Partial`: some parts work, but the workflow is incomplete or limited
- `Missing`: not implemented yet

## Articles

### Canonical Article Fields

| Article field | Expected support | Current status | Notes |
| --- | --- | --- | --- |
| `id` | direct table field | Supported | First-class in mapping and article reads/writes |
| `title` | direct table field | Supported | First-class in mapping and article reads/writes |
| `slug` | direct table field | Supported | First-class in mapping and slug validation exists |
| `content` | direct table field | Supported | First-class in mapping and editor supports markdown/html |
| `excerpt` | direct field or derived fallback | Partial | Direct mapping exists; derived fallback still needs strengthening |
| `status` | direct field or derived from publish state | Partial | Direct mapping exists; derived behavior exists but is still basic |
| `published_at` | direct field or derived from status | Partial | Direct mapping exists; derived behavior exists but is still basic |
| `author` | foreign key or embedded author value | Partial | Detection and list resolution exist; editor/save flow still incomplete |
| `categories` | join, array, json, or embedded | Partial | Detection and list resolution exist; editor/save flow still incomplete |
| `tags` | join, array, json, or embedded | Partial | Detection and list resolution exist; editor/save flow still incomplete |
| `seo` | mapped from SEO subfields | Partial | Mapping supports SEO subfields; editor and fallback behavior need more work |
| `cover_image` | direct field | Partial | Mapping exists; editor workflow still limited |
| `custom_fields` | JSON field | Partial | Mapping exists; editor workflow still limited |

### Article Mapping Techniques

| Technique | Required support | Current status | Notes |
| --- | --- | --- | --- |
| `table` | core article fields | Supported | Primary read/write path |
| `derived` | status, excerpt, SEO fallbacks | Partial | Exists in limited form |
| relation-aware resolution | author, categories, tags | Partial | List/read path is stronger than edit/save path |
| graceful partial mapping | work with incomplete schemas | Partial | Works in many cases, but UX still needs refinement |

### Article Work Still Pending

- Make the editor fully respect confirmed author/category/tag strategies
- Improve derived fallback rules for `status`, `published_at`, `excerpt`, and SEO
- Add stronger editing support for `cover_image` and `custom_fields`

## Authors

### Author Strategy Support

| Strategy | Required support | Current status | Notes |
| --- | --- | --- | --- |
| dedicated authors table | detect, map, read | Partial | Detection and reads exist; CRUD is still missing |
| article foreign key -> authors table | detect, map, read | Partial | Works for reads and mapping; editor/save flow still needs work |
| embedded author fields in article row | detect, map, read distinct values | Partial | Basic detection/reading exists; parsing is still shallow |
| derived distinct values from article rows | detect, map, read | Partial | Closest behavior is embedded distinct-value reading; needs stronger handling |
| `none` | capability-aware unavailable state | Supported | Page can stay honest when no author structure exists |

### Author Work Still Pending

- Proper CRUD for table-backed authors
- Better embedded author parsing
- Better support for composite display values like `first_name + last_name`
- Better article editor integration for choosing author values

## Categories

### Category Strategy Support

| Strategy | Required support | Current status | Notes |
| --- | --- | --- | --- |
| dedicated categories table | detect, map, read | Partial | Detection and reads exist; CRUD is still missing |
| join table | detect, map, read | Partial | Detection and reads exist; editing is still incomplete |
| array column | detect, map, read | Partial | Basic support exists |
| JSON/JSONB array | detect, map, read | Partial | Basic support exists |
| embedded/comma-separated values | detect, map, read | Partial | Basic parsing exists; edge cases need work |
| `none` | capability-aware unavailable state | Supported | Page can stay honest when no category structure exists |

### Category Work Still Pending

- Full CRUD for table-backed categories
- Better join-table editing and preview
- Better array/JSON parsing edge cases
- Better distinction between read-only limited mode and editable supported mode
- Better article editor support across all configured category strategies

## Tags

### Tag Strategy Support

| Strategy | Required support | Current status | Notes |
| --- | --- | --- | --- |
| dedicated tags table | detect, map, read | Partial | Detection and reads exist; CRUD is still missing |
| join table | detect, map, read | Partial | Detection and reads exist; editing is still incomplete |
| array column | detect, map, read | Partial | Basic support exists |
| JSON/JSONB array | detect, map, read | Partial | Basic support exists |
| embedded/comma-separated values | detect, map, read | Partial | Basic parsing exists; edge cases need work |
| `none` | capability-aware unavailable state | Supported | Page can stay honest when no tag structure exists |

### Tag Work Still Pending

- Full CRUD for table-backed tags
- Better join-based tag editing
- Better JSON/array handling
- Better article editor support across all configured tag strategies
- Cleaner limited-mode behavior

## Mapping Techniques We Must Support

| Technique | Articles | Authors | Categories | Tags | Current status |
| --- | --- | --- | --- | --- | --- |
| `table` | yes | yes | yes | yes | Partial |
| `foreign_key` | yes | yes | no | no | Partial |
| `join` | relation-aware | no | yes | yes | Partial |
| `array` | yes | no | yes | yes | Partial |
| `json_array` | yes | no | yes | yes | Partial |
| `embedded` | yes | yes | yes | yes | Partial |
| `derived` | yes | yes | limited | limited | Partial |
| `none` | yes | yes | yes | yes | Supported |

## Overall Summary

| Area | Current status |
| --- | --- |
| canonical content model | Supported |
| source strategy model | Supported |
| schema graph foundation | Supported |
| article detection | Partial |
| author/category/tag detection | Partial |
| mapping confirmation/edit flow | Supported |
| mapping page UX for article fields and technique-specific configuration | Supported |
| capability-aware pages | Partial |
| direct and server-side generic reads | Partial |
| full editing flows | Missing |
| tests and schema fixtures | Missing |

## Immediate Build Priorities

1. Finish article-side support for the full canonical field set in the editor and save flow
2. Finish editable author/category/tag handling across supported strategies
3. Improve derived behaviors and capability-aware UX
4. Add schema fixtures and tests for table, foreign key, join, array, JSON, and embedded patterns
