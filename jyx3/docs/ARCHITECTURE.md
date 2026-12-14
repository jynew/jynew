# JYX3 Architecture Overview

```
jyx3/
├── src/
│   ├── core/                  # Pure TypeScript (NO React, NO Three.js)
│   │   ├── schema/            # Zod schemas (modSchema.ts, saveSchema.ts)
│   │   ├── rpg/               # Role stats, equipment, cultivation manuals (roleLogic.ts)
│   │   ├── battle/            # Tactical grid, BFS pathing, 5 AoE shapes, greedy AI (battleEngine.ts)
│   │   ├── events/            # Async visual node-graph runner (eventRunner.ts)
│   │   ├── mod/               # Schema + cross-reference validator (validateMod.ts)
│   │   └── __tests__/         # Vitest headless unit tests
│   ├── assets/                # Procedural SVG portraits/icons + Web Audio pentatonic synth
│   ├── data/                  # Built-in self-contained SAMPLE_MOD ("Azure Cloud Chronicles")
│   ├── engine/                # Three.js SceneRenderer (Explore / Battle / Editor) + Procedural Models + glTF hook
│   ├── platform/              # Unified storage (Tauri v2 IPC <-> Browser localStorage)
│   ├── store/                 # Zustand gameStore & editorStore (with Undo/Redo)
│   └── ui/                    # React + Tailwind v4 Game HUD & WYSIWYG MOD Editor
├── src-tauri/                 # Tauri v2 Rust lightweight shell (PC / Android / iOS)
├── scripts/                   # CLI tools: validate-mod.ts, export-schema.ts
└── schemas/                   # Generated JSON Schema (mod.schema.json)
```

## Design Principles
1. **Strict Separation of Concerns**: `src/core` runs anywhere (Node, Vitest, Web, Tauri, AI validation scripts).
2. **Data-Driven Everything**: Scenes, entities, battle grids, skills, items, shops, and branching story graphs live inside a single portable `ModPackage` JSON document.
3. **Play-in-Editor Round-Trip**: `editorStore` and `gameStore` share `ModPackage` cleanly so creators can jump from editing any 3D scene directly into live playtesting and back.
