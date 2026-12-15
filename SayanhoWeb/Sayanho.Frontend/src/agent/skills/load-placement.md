---
name: load-placement
description: Legacy redirect — load the 5 dedicated specialist-* skills instead (specialist-fans-ventilation, specialist-lighting, specialist-switchboards, specialist-plug-sockets, specialist-hvac-waterheating).
appliesTo: layout
---

# Legacy Skill Redirect

This legacy file has been replaced by 5 dedicated layer-by-layer specialist skills. **Do not design from this file** — load the exact specialist for your current layer via `load_skill`:

1. **Layer 1 (Fans & Exhaust)**: `load_skill("specialist-fans-ventilation")`
2. **Layer 2 (Lights & Lux)**: `load_skill("specialist-lighting")`
3. **Layer 3 (Switch Boards & Call Bell)**: `load_skill("specialist-switchboards")`
4. **Layer 4 (Plug Points & 5A/16A Sockets)**: `load_skill("specialist-plug-sockets")`
5. **Layer 5 (AC & Geyser Points)**: `load_skill("specialist-hvac-waterheating")`
