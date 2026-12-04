package simclient

import (
	"math"
	"strconv"
	"strings"

	"yaop-server/internal/simclient/model"
)

// Reference codec for yaop-doc/1 (spec/text.md) and object round-trip (spec/object.md).

const (
	mathGlyph       = "\uFFFC"
	objectLinkPref  = "lumen://object/"
	defaultEmoji    = "\U0001F4A1"
	defaultLanguage = "kotlin"
	defaultPdfName  = "document.pdf"
	canvasText      = "Whiteboard Canvas"
)

var artifactColors = map[string]bool{
	"#000000": true, "#000": true, "black": true,
	"#ffffff": true, "#fff": true, "white": true,
}

var runStyleKeys = []string{
	"bold", "italic", "underline", "strike", "code", "highlight",
	"href", "text_color", "bg_color",
}

var validBlockTypes = map[string]bool{
	"paragraph": true, "heading": true, "bullet_list": true, "numbered_list": true,
	"alphabetic_list": true, "roman_list": true, "todo": true, "toggle": true,
	"quote": true, "callout": true, "code": true, "math": true, "divider": true,
	"table": true, "embed": true, "image": true, "audio": true, "pdf": true,
	"bookmark": true, "canvas": true, "group": true,
}

var knownBlockKeys = map[string]bool{
	"id": true, "type": true, "indent": true, "block_color": true, "group_id": true,
	"text": true, "runs": true, "children": true, "level": true, "number": true,
	"checked": true, "expanded": true, "callout_type": true, "emoji": true,
	"language": true, "latex": true, "display": true, "align": true, "rows": true,
	"object_id": true, "view_mode": true, "asset_id": true, "width_percent": true,
	"duration_seconds": true, "page_count": true, "last_read_page": true,
	"file_name": true, "url": true, "title": true, "description": true,
	"domain": true, "thumbnail_url": true, "favicon_url": true, "canvas_data": true,
}

var indentlessBlockTypes = map[string]bool{
	"code": true, "math": true, "divider": true, "table": true, "embed": true,
	"image": true, "audio": true, "pdf": true, "bookmark": true,
}

var calloutTypes = map[string]bool{
	"NOTE": true, "INFO": true, "IDEA": true, "WARNING": true,
}

var legacyTextMarkers = []string{"\u25CB ", "\u2714 ", "\u25B6 ", "\u25BC "}

// NormalizeRunColor maps a run colour to a canonical palette name, dropping pure black/white
// and unrecognized values (spec/text.md §Normalization 2).
func NormalizeRunColor(raw any) string {
	s, ok := raw.(string)
	if !ok {
		return ""
	}
	trimmed := strings.TrimSpace(s)
	if artifactColors[strings.ToLower(trimmed)] {
		return ""
	}
	return TagColorName(trimmed)
}

// NormalizeRuns canonicalizes wire runs: drops artifact colors, keeps only active marks,
// and merges adjacent plain-text spans with identical styles (spec/text.md §Spans).
func NormalizeRuns(raw []any) []any {
	out := make([]any, 0, len(raw))
	for _, item := range raw {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		r := parseWireRun(m)
		if r == nil {
			continue
		}
		if !isPlainTextRun(r) {
			out = append(out, r)
			continue
		}
		if strVal(r["text"]) == "" {
			continue
		}
		if len(out) > 0 {
			if prev, ok := out[len(out)-1].(map[string]any); ok && isPlainTextRun(prev) && sameRunStyle(prev, r) {
				prev["text"] = strVal(prev["text"]) + strVal(r["text"])
				continue
			}
		}
		out = append(out, r)
	}
	return out
}

func parseWireRun(raw map[string]any) map[string]any {
	if strVal(raw["type"]) == "math" {
		r := map[string]any{"text": mathGlyph, "type": "math"}
		if latex := strVal(raw["latex"]); latex != "" {
			r["latex"] = latex
		}
		if boolVal(raw["display"]) {
			r["display"] = true
		}
		return r
	}

	objectID := strVal(raw["object_id"])
	href := strVal(raw["href"])
	target := objectID
	if target == "" && strings.HasPrefix(href, objectLinkPref) {
		target = strings.TrimPrefix(href, objectLinkPref)
		if target == "" {
			target = strVal(raw["text"])
		}
	}
	if target != "" {
		label := strVal(raw["text"])
		if label == "" {
			label = target
		}
		r := map[string]any{"text": label, "object_id": target}
		if bid := strVal(raw["block_id"]); bid != "" {
			r["block_id"] = bid
		}
		return r
	}

	tagID := strVal(raw["tag_id"])
	declaredName := strings.TrimPrefix(strVal(raw["tag_name"]), "#")
	if tagID != "" || declaredName != "" {
		name := declaredName
		if name == "" {
			name = strings.TrimPrefix(strVal(raw["text"]), "#")
		}
		if tagID == "" {
			tagID = TagKey(name)
		}
		return map[string]any{"text": "#" + name, "tag_id": tagID, "tag_name": name}
	}

	if date := strVal(raw["date"]); date != "" {
		r := map[string]any{"text": date, "date": date}
		if boolVal(raw["has_time"]) {
			r["has_time"] = true
		}
		return r
	}

	r := map[string]any{"text": strVal(raw["text"])}
	for _, k := range []string{"bold", "italic", "underline", "strike", "code", "highlight"} {
		if boolVal(raw[k]) {
			r[k] = true
		}
	}
	if href != "" {
		r["href"] = href
	}
	if tc := NormalizeRunColor(raw["text_color"]); tc != "" {
		r["text_color"] = tc
	}
	if bc := NormalizeRunColor(raw["bg_color"]); bc != "" {
		r["bg_color"] = bc
	}
	return r
}

func isPlainTextRun(r map[string]any) bool {
	_, hasObj := r["object_id"]
	_, hasTagID := r["tag_id"]
	_, hasTagName := r["tag_name"]
	_, hasDate := r["date"]
	return !hasObj && !hasTagID && !hasTagName && !hasDate && strVal(r["type"]) != "math"
}

func sameRunStyle(a, b map[string]any) bool {
	for _, k := range runStyleKeys {
		if a[k] != b[k] {
			return false
		}
	}
	return true
}

// RunsToText derives the plain-text shadow of normalized runs (spec/text.md §Normalization 1).
func RunsToText(runs []any) string {
	var b strings.Builder
	for _, item := range runs {
		r, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if date := strVal(r["date"]); date != "" {
			b.WriteString(date)
			continue
		}
		_, hasTagID := r["tag_id"]
		_, hasTagName := r["tag_name"]
		if hasTagID || hasTagName {
			name := strings.TrimPrefix(strVal(r["tag_name"]), "#")
			if name == "" {
				b.WriteString("#tag")
			} else {
				b.WriteByte('#')
				b.WriteString(name)
			}
			continue
		}
		if strVal(r["object_id"]) != "" {
			label := strings.TrimSpace(strings.TrimPrefix(strVal(r["text"]), "@"))
			if label == "" {
				b.WriteString("@mention")
			} else {
				b.WriteByte('@')
				b.WriteString(label)
			}
			continue
		}
		b.WriteString(strVal(r["text"]))
	}
	return b.String()
}

// NormalizeBlocks canonicalizes a wire block list (spec/text.md): flattens nested groups,
// normalizes runs and text shadows, and preserves unknown block fields.
func NormalizeBlocks(raw []any) []map[string]any {
	out := make([]map[string]any, 0, len(raw))
	flattenBlocks(raw, "", &out)
	return out
}

func flattenBlocks(items []any, forcedGroupID string, out *[]map[string]any) {
	for _, item := range items {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if strVal(m["type"]) == "group" {
			gid := strVal(m["id"])
			children, _ := m["children"].([]any)
			if len(children) > 0 {
				flattenBlocks(children, gid, out)
				continue
			}
			*out = append(*out, normalizeOneBlock(m, gid, "paragraph"))
			continue
		}
		gid := forcedGroupID
		if gid == "" {
			gid = strVal(m["group_id"])
		}
		*out = append(*out, normalizeOneBlock(m, gid, ""))
	}
}

func normalizeOneBlock(raw map[string]any, groupID, forcedType string) map[string]any {
	id := strVal(raw["id"])
	declared := forcedType
	if declared == "" {
		declared = strVal(raw["type"])
		if declared == "" {
			declared = "paragraph"
		}
	}
	btype := "paragraph"
	if declared != "group" && validBlockTypes[declared] {
		btype = declared
	}

	b := map[string]any{"id": id, "type": btype}
	if level := blockIndentLevel(raw, btype); level > 0 {
		b["indent"] = float64(level + 1)
	}
	if bc := strings.TrimSpace(strVal(raw["block_color"])); bc != "" {
		b["block_color"] = bc
	}
	if groupID != "" {
		b["group_id"] = groupID
	}

	switch btype {
	case "heading":
		b["level"] = float64(clampInt(intVal(raw["level"], 1), 1, 4))
		runs := blockRunsOf(raw)
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "numbered_list", "alphabetic_list", "roman_list":
		b["number"] = float64(intVal(raw["number"], 1))
		runs := blockRunsOf(raw)
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "todo":
		runs := blockRunsOf(raw)
		checked, hasChecked := raw["checked"].(bool)
		if !hasChecked {
			checked = strings.HasPrefix(strVal(raw["text"]), "\u2714")
		}
		b["checked"] = checked
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "toggle":
		runs := blockRunsOf(raw)
		expanded, hasExpanded := raw["expanded"].(bool)
		if !hasExpanded {
			expanded = !strings.HasPrefix(strVal(raw["text"]), "\u25B6")
		}
		b["expanded"] = expanded
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "callout":
		runs := blockRunsOf(raw)
		ct := strVal(raw["callout_type"])
		if !calloutTypes[ct] {
			ct = "NOTE"
		}
		emoji := strVal(raw["emoji"])
		if emoji == "" {
			emoji = defaultEmoji
		}
		b["callout_type"] = ct
		b["emoji"] = emoji
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "code":
		code := codeTextOf(raw)
		lang := strVal(raw["language"])
		if lang == "" {
			lang = defaultLanguage
		}
		b["language"] = lang
		b["text"] = code
		b["runs"] = []any{map[string]any{"text": code}}
	case "math":
		latex := mathLatexOf(raw)
		b["text"] = mathGlyph
		b["runs"] = []any{map[string]any{"text": mathGlyph, "type": "math", "latex": latex, "display": true}}
	case "divider":
		b["text"] = mathGlyph
		b["runs"] = []any{}
	case "table":
		b["text"] = ""
		b["runs"] = []any{}
		if align := tableAlignOf(raw); len(align) > 0 {
			b["align"] = align
		}
		b["rows"] = tableRowsOf(raw)
	case "embed":
		oid := strVal(raw["object_id"])
		if oid == "" {
			oid = strVal(raw["text"])
		}
		vm := strVal(raw["view_mode"])
		if vm == "" {
			vm = "card"
		}
		b["object_id"] = oid
		b["view_mode"] = vm
		b["text"] = oid
		b["runs"] = []any{}
	case "image":
		runs := blockRunsOf(raw)
		b["asset_id"] = strVal(raw["asset_id"])
		b["width_percent"] = widthPercentOf(raw)
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "audio":
		runs := blockRunsOf(raw)
		b["asset_id"] = strVal(raw["asset_id"])
		b["duration_seconds"] = float64(intVal(raw["duration_seconds"], 0))
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	case "pdf":
		fn := strVal(raw["file_name"])
		if fn == "" {
			fn = defaultPdfName
		}
		pc := intVal(raw["page_count"], 1)
		if pc < 1 {
			pc = 1
		}
		lr := intVal(raw["last_read_page"], 1)
		if lr < 1 {
			lr = 1
		}
		b["asset_id"] = strVal(raw["asset_id"])
		b["page_count"] = float64(pc)
		b["last_read_page"] = float64(lr)
		b["file_name"] = fn
		b["text"] = fn
		b["runs"] = []any{}
	case "bookmark":
		title := strVal(raw["title"])
		url := strVal(raw["url"])
		b["url"] = url
		b["title"] = title
		b["description"] = strVal(raw["description"])
		b["domain"] = strVal(raw["domain"])
		for _, k := range []string{"thumbnail_url", "favicon_url", "object_id"} {
			if v := strVal(raw[k]); v != "" {
				b[k] = v
			}
		}
		if title != "" {
			b["text"] = title
		} else {
			b["text"] = url
		}
		b["runs"] = []any{}
	case "canvas":
		if cd, ok := raw["canvas_data"].(map[string]any); ok {
			b["canvas_data"] = cd
		} else {
			b["canvas_data"] = map[string]any{"id": id}
		}
		b["text"] = canvasText
		b["runs"] = []any{}
	default:
		runs := blockRunsOf(raw)
		b["text"] = RunsToText(runs)
		b["runs"] = runs
	}

	// Passthrough unknown fields (spec/text.md §Unknown fields).
	for k, v := range raw {
		if !knownBlockKeys[k] {
			if _, exists := b[k]; !exists {
				b[k] = v
			}
		}
	}
	return b
}

// NormalizeTaskStatus maps legacy task status aliases to canonical ids (spec/types.md).
// Unknown values (custom options) are returned unchanged.
func NormalizeTaskStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "opt_done", "done", "hecho", "completada", "completed":
		return "done"
	case "opt_in_progress", "in_progress", "doing", "en_progreso":
		return "in_progress"
	case "opt_todo", "todo":
		return "todo"
	default:
		return raw
	}
}

// NormalizeObject normalizes an object's blocks, title runs, legacy task status, links and
// property_links according to spec/object.md, spec/text.md and spec/types.md.
func NormalizeObject(o model.Object) model.Object {
	if o.Properties == nil {
		o.Properties = map[string]any{}
	} else {
		cp := make(map[string]any, len(o.Properties))
		for k, v := range o.Properties {
			cp[k] = v
		}
		o.Properties = cp
	}
	if strings.EqualFold(strings.TrimSpace(o.TypeID), model.CanonicalTypeTask) {
		if s, ok := o.Properties["status"].(string); ok {
			o.Properties["status"] = NormalizeTaskStatus(s)
		}
	}
	if len(o.TitleRuns) > 0 {
		o.TitleRuns = NormalizeRuns(o.TitleRuns)
		o.Title = RunsToText(o.TitleRuns)
	}
	if rawBlocks, ok := o.Properties["blocks"].([]any); ok {
		norm := NormalizeBlocks(rawBlocks)
		asAny := make([]any, len(norm))
		for i, b := range norm {
			asAny[i] = b
		}
		o.Properties["blocks"] = asAny
	}
	o.Links = DeriveLinks(o)
	if o.Links == nil {
		o.Links = []string{}
	}
	o.PropertyLinks = DerivePropertyLinks(o.ID, o.Properties)
	return o
}

func blockRunsOf(raw map[string]any) []any {
	if rawRuns, ok := raw["runs"].([]any); ok && len(rawRuns) > 0 {
		return NormalizeRuns(rawRuns)
	}
	plain := stripLegacyMarker(strVal(raw["text"]))
	if plain == "" {
		return []any{}
	}
	return []any{map[string]any{"text": plain}}
}

func stripLegacyMarker(s string) string {
	for _, m := range legacyTextMarkers {
		if strings.HasPrefix(s, m) {
			return strings.TrimPrefix(s, m)
		}
	}
	return s
}

func firstRunMap(raw map[string]any) map[string]any {
	runs, _ := raw["runs"].([]any)
	for _, item := range runs {
		if m, ok := item.(map[string]any); ok {
			return m
		}
	}
	return nil
}

func codeTextOf(raw map[string]any) string {
	text, ok := raw["text"].(string)
	if !ok {
		if fr := firstRunMap(raw); fr != nil {
			text = strVal(fr["text"])
		}
	}
	return strings.ReplaceAll(text, "\u2028", "\n")
}

func mathLatexOf(raw map[string]any) string {
	if fr := firstRunMap(raw); fr != nil {
		if l := strVal(fr["latex"]); l != "" {
			return l
		}
	}
	return strings.ReplaceAll(strVal(raw["text"]), mathGlyph, "")
}

func tableAlignOf(raw map[string]any) []any {
	declared, _ := raw["align"].([]any)
	out := make([]any, 0, len(declared))
	for _, v := range declared {
		if s, ok := v.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func tableRowsOf(raw map[string]any) []any {
	declared, _ := raw["rows"].([]any)
	if len(declared) == 0 {
		emptyRow := func() []any { return []any{map[string]any{"text": ""}, map[string]any{"text": ""}} }
		return []any{emptyRow(), emptyRow(), emptyRow()}
	}
	out := make([]any, len(declared))
	for i, row := range declared {
		cells, ok := row.([]any)
		if !ok {
			out[i] = []any{map[string]any{"text": ""}, map[string]any{"text": ""}}
			continue
		}
		r := make([]any, len(cells))
		for j, cell := range cells {
			val := cell
			if m, ok := cell.(map[string]any); ok {
				val = m["text"]
			}
			switch v := val.(type) {
			case string:
				r[j] = map[string]any{"text": v}
			case float64:
				r[j] = map[string]any{"text": strconv.FormatFloat(v, 'f', -1, 64)}
			default:
				r[j] = map[string]any{"text": ""}
			}
		}
		out[i] = r
	}
	return out
}

func widthPercentOf(raw map[string]any) float64 {
	v := 1.0
	if f, ok := raw["width_percent"].(float64); ok {
		v = f
	}
	if v < 0.25 {
		v = 0.25
	} else if v > 1.0 {
		v = 1.0
	}
	return math.Round(v*10000) / 10000
}

func blockIndentLevel(raw map[string]any, btype string) int {
	if indentlessBlockTypes[btype] {
		return 0
	}
	return clampInt(intVal(raw["indent"], 1)-1, 0, 6)
}

func strVal(v any) string {
	s, _ := v.(string)
	return s
}

func boolVal(v any) bool {
	b, _ := v.(bool)
	return b
}

func intVal(v any, def int) int {
	if f, ok := v.(float64); ok {
		return int(f)
	}
	return def
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}
