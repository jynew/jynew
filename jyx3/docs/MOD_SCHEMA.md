# JYX3 MOD Schema & Event DSL Guide

Every JYX3 MOD is a single self-contained JSON document (`.jyx3mod.json`) validated by `ModPackageSchema` (`src/core/schema/modSchema.ts`) and exported to `schemas/mod.schema.json`.

## Top-Level Structure

- `schemaVersion`: `"1.0.0"`
- `meta`: `{ id, name, version, author, description, tags }`
- `startSceneId` / `protagonistId` / `startingPartyIds` / `startingSilver` / `startingItems`
- `characters[]`: Jin Yong-style stats (`maxHp`, `maxMp`, `attack`, `defence`, `qinggong`, `iq`, `quanzhang`, `yujian`, `shuadao`, `qimen`, `anqi`, `heal`, `usePoison`, `dePoison`, `antiPoison`, `pinde`, `zuoyouhubo`, `skills[]`)
- `skills[]`: Martial arts supporting `POINT`, `LINE`, `CROSS`, `RECT`, and `RHOMBUS` `coverType`
- `items[]`: `weapon`, `armor`, `consumable`, `manual`, `hidden_weapon`, `quest`
- `scenes[]`: 3D scene definitions (`theme`, `props[]`, `npcs[]`, `chests[]`, `portals[]`, `triggers[]`, `battleGrid`)
- `battles[]`: Tactical battle encounters referencing a `sceneId` battle grid
- `shops[]`: Merchant inventories
- `events[]`: Visual node graphs (`EventGraph`)

## CLI Validation

```bash
pnpm run export:schema
pnpm run validate:mod path/to/custom.jyx3mod.json
```
