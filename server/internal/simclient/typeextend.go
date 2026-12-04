package simclient

// ExtendStandardProps applies spec/types.md rule 5: the standard property definitions first (their
// kind and options as they are), then the synced definitions whose key is new. A standard select
// also gets the synced options whose id is new, after its own. With no standard definitions (a
// custom type) the synced ones are returned as they are.
func ExtendStandardProps(standard, synced []map[string]any) []map[string]any {
	if len(standard) == 0 {
		return synced
	}
	out := make([]map[string]any, 0, len(standard)+len(synced))
	index := map[string]int{}
	for _, p := range standard {
		index[propKey(p)] = len(out)
		out = append(out, p)
	}
	for _, p := range synced {
		key := propKey(p)
		if key == "" {
			continue
		}
		i, ok := index[key]
		if !ok {
			index[key] = len(out)
			out = append(out, p)
			continue
		}
		std := out[i]
		if kind, _ := std["kind"].(string); kind != "select" && kind != "multi_select" {
			continue
		}
		merged := map[string]any{}
		for k, v := range std {
			merged[k] = v
		}
		merged["options"] = appendNewOptions(asList(std["options"]), asList(p["options"]))
		out[i] = merged
	}
	return out
}

func propKey(p map[string]any) string {
	if k, _ := p["key"].(string); k != "" {
		return k
	}
	k, _ := p["id"].(string)
	return k
}

func appendNewOptions(base, extra []any) []any {
	seen := map[string]bool{}
	out := append([]any{}, base...)
	for _, o := range base {
		if m, ok := o.(map[string]any); ok {
			id, _ := m["id"].(string)
			seen[id] = true
		}
	}
	for _, o := range extra {
		m, ok := o.(map[string]any)
		if !ok {
			continue
		}
		id, _ := m["id"].(string)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, m)
	}
	return out
}
