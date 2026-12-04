package simclient

import (
	"regexp"
	"sort"
	"strings"
)

var leadingDate = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}`)

// propertyLinkSkip are the keys whose values never reference anything (spec/object.md §property_links).
var propertyLinkSkip = map[string]bool{"blocks": true, "aliases": true, "summary": true, "icon": true,
	"cover": true, "pinned": true, "is_template": true}

// DerivePropertyLinks is what a client writes as property_links on save (spec/object.md): from
// the properties alone, so it never depends on the device.
func DerivePropertyLinks(id string, props map[string]any) []string {
	set := map[string]bool{}
	for key, value := range props {
		if propertyLinkSkip[key] {
			continue
		}
		switch v := value.(type) {
		case string:
			if leadingDate.MatchString(v) {
				set["daily-"+v[:10]] = true
			}
		case []any:
			for _, item := range v {
				s, ok := item.(string)
				if !ok {
					continue
				}
				if key == "tags" {
					name := strings.TrimSpace(s)
					switch {
					case strings.TrimSpace(strings.TrimPrefix(name, "#")) == "":
					case strings.HasPrefix(name, "tag_"):
						set[name] = true
					default:
						set[TagKey(name)] = true
					}
					continue
				}
				switch {
				case s == "":
				case leadingDate.MatchString(s):
					set["daily-"+s[:10]] = true
				default:
					set[s] = true
				}
			}
		}
	}
	delete(set, id)
	out := make([]string, 0, len(set))
	for s := range set {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}
