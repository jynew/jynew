import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runJyx2LuaScript, type Jyx2LuaBridgeHost } from '../events/luaEventRunner';

function createStubLuaHost(opts: { yesNo?: boolean; battleWin?: boolean; useItemId?: string } = {}) {
  const talks: Array<{ roleId: number; content: string }> = [];
  const items: Record<number, number> = {};
  const joined: number[] = [];
  let ethics = 50;
  let repute = 0;
  let modifiedEventId = -2;

  const host: Jyx2LuaBridgeHost = {
    currentSceneId: '0',
    currentEventIndex: 1,
    currentUseItemId: opts.useItemId,
    talk: async (roleId, content) => {
      talks.push({ roleId, content });
    },
    askYesNo: async () => opts.yesNo ?? true,
    showSelectPanel: async () => 0,
    showMessage: async () => {},
    showToast: () => {},
    showEthics: async () => {},
    showRepute: async () => {},
    weiShop: async () => {},
    tryBattle: async () => opts.battleWin ?? true,
    darkScene: async () => {},
    lightScene: async () => {},
    screenVignette: () => {},
    openScene: async () => {},
    showEndScene: async () => {},
    backToMainMenu: () => {},
    playMusic: () => {},
    playWave: () => {},
    waitSeconds: async () => {},
    addItem: (id, cnt) => {
      items[id] = (items[id] ?? 0) + cnt;
    },
    haveItem: (id) => (items[id] ?? 0) > 0,
    useItemMatch: (id) => opts.useItemId === String(id),
    join: (id) => joined.push(id),
    leave: () => {},
    inTeam: (id) => joined.includes(id),
    teamIsFull: () => joined.length >= 6,
    getTeamMembersCount: () => joined.length + 1,
    getTeamTotalLevel: () => 5,
    getTeamMaxLevel: () => 5,
    judgeFemaleInTeam: () => false,
    allLeave: () => {},
    rest: () => {},
    restTeam: () => {},
    zeroAllMp: () => {},
    getMoneyCount: () => items[174] ?? 0,
    judgeMoney: (n) => (items[174] ?? 0) >= n,
    addEthics: (d) => {
      ethics += d;
    },
    addRepute: (d) => {
      repute += d;
    },
    judgeEthics: () => true,
    judgeAttack: () => true,
    judgeIQ: () => true,
    judgeHeal: () => true,
    judgeQuanzhang: () => true,
    judgeYujian: () => true,
    judgeQimen: () => true,
    judgeDefence: () => true,
    judgeSexual: () => true,
    getRoleLevel: () => 1,
    addExp: () => {},
    addHp: () => {},
    addMp: () => {},
    addAttack: () => {},
    addDefence: () => {},
    addSpeed: () => {},
    addHeal: () => {},
    addQuanzhang: () => {},
    addYujian: () => {},
    addShuadao: () => {},
    addAnqi: () => {},
    addQimen: () => {},
    addWuchang: () => {},
    addAptitude: () => {},
    addAttackPoison: () => {},
    addAntiPoison: () => {},
    addAttr: () => {},
    learnMagic2: () => {},
    setOneMagic: () => {},
    setPersonMpPro: () => {},
    setSexual: () => {},
    setOneUsePoi: () => {},
    npcGetItem: () => {},
    roleUseItem: () => {},
    setFlag: () => {},
    getFlag: () => '',
    setFlagInt: () => {},
    getFlagInt: () => 0,
    modifyEvent: (_sc, _evIdx, _cp, _chg, iEv) => {
      if (iEv !== -2) modifiedEventId = iEv;
    },
    judgeEventNum: () => false,
    judgePointEventNum: () => false,
    add3EventNum: () => {},
    checkEventCount: () => 0,
    replaceSceneObject: () => {},
    openAllScene: () => {},
    judge14BooksPlaced: () => false,
    askSoftStar: async () => {},
    checkBookAndRepute: () => false,
    dead: () => {},
  };

  return { host, talks, items, joined, getEthics: () => ethics, getRepute: () => repute, getModifiedEventId: () => modifiedEventId };
}

describe('luaEventRunner executing real jyx2 ka*.lua scripts', () => {
  it('executes ka1.lua (meeting Hu Fei) with Talk & ModifyEvent', async () => {
    const ka1Path = path.resolve(process.cwd(), '../jyx2/Assets/Mods/JYX2/Lua/ka1.lua');
    const ka1 = fs.readFileSync(ka1Path, 'utf-8');
    const stub = createStubLuaHost();
    await runJyx2LuaScript(ka1, stub.host);
    expect(stub.talks.length).toBe(7);
    expect(stub.talks[0].roleId).toBe(1);
    expect(stub.getModifiedEventId()).toBe(2);
  });

  it('executes ka2.lua (sparring Hu Fei) with AskBattle, TryBattle, goto label, and AddRepute', async () => {
    const ka2Path = path.resolve(process.cwd(), '../jyx2/Assets/Mods/JYX2/Lua/ka2.lua');
    const ka2 = fs.readFileSync(ka2Path, 'utf-8');
    const stub = createStubLuaHost({ yesNo: true, battleWin: true });
    await runJyx2LuaScript(ka2, stub.host);
    expect(stub.getRepute()).toBe(1);
    expect(stub.getModifiedEventId()).toBe(3);
  });

  it('executes ka10.lua (returning Hu family manual via UseItem(133) and recruiting Hu Fei)', async () => {
    const ka10Path = path.resolve(process.cwd(), '../jyx2/Assets/Mods/JYX2/Lua/ka10.lua');
    const ka10 = fs.readFileSync(ka10Path, 'utf-8');
    const stub = createStubLuaHost({ yesNo: true, useItemId: '133' });
    await runJyx2LuaScript(ka10, stub.host);
    expect(stub.joined).toContain(1);
    expect(stub.getEthics()).toBe(53);
  });

  it('executes ka691.lua (opening cutscene) with scaled timeline wait, RoleFace, and PlayTimeline cues', async () => {
    const ka691Path = path.resolve(process.cwd(), '../jyx2/Assets/Mods/JYX2/Lua/ka691.lua');
    const ka691 = fs.readFileSync(ka691Path, 'utf-8');
    const waits: number[] = [];
    const timelines: string[] = [];
    const faces: number[] = [];
    let stoppedCount = 0;

    const base = createStubLuaHost();
    const host: Jyx2LuaBridgeHost = {
      ...base.host,
      waitSeconds: async (sec) => {
        waits.push(sec);
      },
      setRoleFace: (dir) => {
        faces.push(dir);
      },
      playTimeline: (name) => {
        timelines.push(name);
      },
      stopTimeline: () => {
        stoppedCount++;
      },
    };

    await runJyx2LuaScript(ka691, host);
    expect(base.talks.length).toBeGreaterThanOrEqual(20);
    expect(faces).toEqual([1, 0]);
    expect(timelines.length).toBe(7);
    expect(stoppedCount).toBe(7);
    // jyx2_SetTimelineSpeed(3) must divide Wait(10) to ~3.33s, NOT 10s
    expect(waits.every((w) => w < 4)).toBe(true);
  });
});
