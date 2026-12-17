import { LuaFactory, type LuaEngine } from 'wasmoon';

export interface Jyx2LuaBridgeHost {
  currentSceneId: string;
  currentEventIndex: number;
  currentUseItemId?: string;
  talk: (roleId: number, content: string, talkName?: string, talkType?: number) => Promise<void>;
  askYesNo: (prompt: string) => Promise<boolean>;
  showSelectPanel: (roleId: number, prompt: string, options: string[]) => Promise<number>;
  showMessage: (msg: string) => Promise<void>;
  showToast: (msg: string) => void;
  showEthics: () => Promise<void>;
  showRepute: () => Promise<void>;
  weiShop: () => Promise<void>;
  tryBattle: (battleId: number) => Promise<boolean>;
  darkScene: () => Promise<void>;
  lightScene: () => Promise<void>;
  screenVignette: (on: boolean) => void;
  openScene: (sceneId: number) => Promise<void>;
  showEndScene: () => Promise<void>;
  backToMainMenu: () => void;
  playMusic: (musicId: number) => void;
  changeMMapMusic?: (musicId: number) => void;
  playWave: (waveId: number) => void;
  waitSeconds: (sec: number) => Promise<void>;

  addItem: (itemId: number, count: number, showHint: boolean) => void;
  haveItem: (itemId: number) => boolean;
  useItemMatch: (itemId: number) => boolean;

  join: (roleId: number, showHint: boolean) => void;
  leave: (roleId: number, showHint: boolean) => void;
  inTeam: (roleId: number) => boolean;
  teamIsFull: () => boolean;
  getTeamMembersCount: () => number;
  getTeamTotalLevel: () => number;
  getTeamMaxLevel: () => number;
  judgeFemaleInTeam: () => boolean;
  allLeave: () => void;
  rest: () => void;
  restFight?: () => void;
  restTeam: () => void;
  zeroAllMp: () => void;

  getMoneyCount: () => number;
  judgeMoney: (amount: number) => boolean;
  addEthics: (delta: number) => void;
  addRepute: (delta: number) => void;
  judgeEthics: (roleId: number, low: number, high: number) => boolean;
  judgeAttack: (roleId: number, low: number, high: number) => boolean;
  judgeIQ: (roleId: number, low: number, high: number) => boolean;
  judgeHeal: (roleId: number, low: number, high: number) => boolean;
  judgeQuanzhang: (roleId: number, low: number, high: number) => boolean;
  judgeYujian: (roleId: number, low: number, high: number) => boolean;
  judgeQimen: (roleId: number, low: number, high: number) => boolean;
  judgeDefence: (roleId: number, low: number, high: number) => boolean;
  judgeWch?: (roleId: number, low: number, high: number) => boolean;
  judgeAttackPoison?: (roleId: number, low: number, high: number) => boolean;
  judgeSexual: (sex: number) => boolean;
  getRoleLevel: (roleId: number) => number;
  addLevelReturnUper?: (roleId: number, delta: number) => number;
  addExp: (roleId: number, delta: number, showHint: boolean) => void;
  addHp: (roleId: number, delta: number, showHint: boolean) => void;
  addMp: (roleId: number, delta: number, showHint: boolean) => void;
  addAttack: (roleId: number, delta: number) => void;
  addDefence: (roleId: number, delta: number) => void;
  addSpeed: (roleId: number, delta: number) => void;
  addHeal: (roleId: number, delta: number) => void;
  addQuanzhang: (roleId: number, delta: number) => void;
  addYujian: (roleId: number, delta: number) => void;
  addShuadao: (roleId: number, delta: number) => void;
  addAnqi: (roleId: number, delta: number) => void;
  addQimen: (roleId: number, delta: number) => void;
  addWuchang: (roleId: number, delta: number) => void;
  addAptitude: (roleId: number, delta: number) => void;
  addAttackPoison: (roleId: number, delta: number) => void;
  addAntiPoison: (roleId: number, delta: number) => void;
  addAttr: (roleId: number, attrName: string, delta: number, dispName: string) => void;
  learnMagic2: (roleId: number, magicId: number, noDisplay: number) => void;
  setOneMagic: (roleId: number, idx: number, magicId: number, level: number) => void;
  setPersonMpPro: (roleId: number, val: number) => void;
  setSexual: (roleId: number, val: number) => void;
  setOneUsePoi: (roleId: number, val: number) => void;
  npcGetItem: (roleId: number, itemId: number, count: number) => void;
  roleUseItem: (roleId: number, itemId: number) => void;
  roleUnequipItem?: (roleId: number, itemId: number) => void;

  setFlag: (key: string, val: string) => void;
  getFlag: (key: string) => string;
  setFlagInt: (key: string, val: number) => void;
  getFlagInt: (key: string) => number;

  modifyEvent: (
    scene: number,
    eventIndex: number,
    canPass: number,
    changeTo: number,
    interactiveEventId: number,
    useItemEventId: number,
    enterEventId: number,
    pic0: number,
    pic1: number,
    pic2: number,
    x: number,
    y: number,
    z: number
  ) => void | Promise<void>;
  judgeScenePic?: (scene: number, eventIndex: number, pic: number) => boolean;
  judgeEventNum: (eventIndex: number, value: number) => boolean;
  judgePointEventNum: (eventIndex: number, targetEvent: number, value: number) => boolean;
  add3EventNum: (scene: number, eventIndex: number, v1: number, v2: number, v3: number) => void;
  checkEventCount: (scene: number, eventIndex: number, targetEvent: number) => number;
  replaceSceneObject: (scene: string, objPath: string, state: string) => void;
  fixMapObject?: (key: string, val: string) => void;
  openAllScene: () => void;
  judge14BooksPlaced: () => boolean;
  askSoftStar: () => Promise<void>;
  fightForTop?: () => Promise<void>;
  checkBookAndRepute: () => boolean;
  dead: () => void;
  setRoleFace?: (dir: number) => void;
  cameraFollow?: (objPath: string) => void;
  cameraFollowPlayer?: () => void;
  walkFromTo?: (fromName: string, toName: string) => Promise<void>;
  playTimeline?: (
    name: string,
    playMode: number,
    isMovePlayer: boolean,
    tagRole: string,
    speed?: number
  ) => void;
  stopTimeline?: (name: string) => void;
  movePlayer?: (targetName: string, parentPath?: string, targetObj?: string) => void;
  switchRoleAnimation?: (rolePath: string, animPath: string, scene?: string) => void;
  tryDynamicBattle?: (cfg: {
    mapScene?: string;
    exp?: number;
    music?: number;
    enemies: Array<{
      characterId: string;
      level?: number;
      maxHp?: number;
      maxMp?: number;
      skills?: Array<{ skillId: string; level: number }>;
    }>;
  }) => Promise<boolean>;
  getRoleConfig?: (roleId: number) => {
    id: number;
    name: string;
    level: number;
    maxHp: number;
    maxMp: number;
    skills: Array<{ skillId: string; level: number }>;
  } | null;
  getItemName?: (itemId: number) => string;
  autoSave?: () => void;
}

let sharedFactory: LuaFactory | null = null;
export function getSharedLuaFactory(): LuaFactory {
  if (!sharedFactory) {
    const wasmUri =
      typeof window !== 'undefined' && typeof document !== 'undefined'
        ? new URL('wasm/glue.wasm', document.baseURI).href
        : undefined;
    sharedFactory = new LuaFactory(wasmUri);
  }
  return sharedFactory;
}

/**
 * Registers all built-in JYX2/JYX3 Lua bridge host bindings & Lua prelude on a `LuaEngine`.
 * Accepts a dynamic `getHost()` getter so a persistent `ModExtensionRuntime` can swap the active
 * event `Jyx2LuaBridgeHost` across event invocations without recreating the VM.
 * When `enableBridgeHooks` is true, hookable bridge functions (`AddItem`, `AddAttr`, `AddEthics`,
 * `AddRepute`, `Join`, `Leave`, `Dead`, `jyx2_ShowEndScene`, `Talk`, `TryBattle`, `OpenScene`)
 * automatically route through `__jyx3_dispatch_hook("bridge.<name>", ctx, defaultFn)`.
 */
export async function installJyx2LuaBridge(
  lua: LuaEngine,
  getHost: () => Jyx2LuaBridgeHost | null,
  opts?: { enableBridgeHooks?: boolean }
): Promise<void> {
  const h = () => {
    const cur = getHost();
    if (!cur) {
      throw new Error('当前未处于剧情事件上下文，无法调用该场景事件接口');
    }
    return cur;
  };
  const hOpt = () => getHost();

  // Register host JS functions
  lua.global.set('__talk', (roleId: number, content: string, talkName?: string, talkType?: number) =>
    h().talk(Number(roleId ?? 0), String(content ?? ''), talkName ? String(talkName) : undefined, Number(talkType ?? 0))
  );
  lua.global.set('__askYesNo', (prompt: string) => h().askYesNo(String(prompt)));
  lua.global.set('__showSelect', (roleId: number, prompt: string, optsArr: string[]) =>
    h().showSelectPanel(Number(roleId ?? 0), String(prompt ?? ''), Array.isArray(optsArr) ? optsArr.map(String) : [])
  );
  lua.global.set('__showMessage', (msg: string) => h().showMessage(String(msg ?? '')));
  lua.global.set('__showToast', (msg: string) => hOpt()?.showToast(String(msg ?? '')));
  lua.global.set('__showEthics', () => h().showEthics());
  lua.global.set('__showRepute', () => h().showRepute());
  lua.global.set('__weiShop', () => h().weiShop());
  lua.global.set('__tryBattle', (battleId: number) => h().tryBattle(Number(battleId)));
  lua.global.set('__darkScene', () => h().darkScene());
  lua.global.set('__lightScene', () => h().lightScene());
  lua.global.set('__screenVignette', (on: boolean) => hOpt()?.screenVignette(Boolean(on)));
  lua.global.set('__openScene', (sid: number) => h().openScene(Number(sid)));
  lua.global.set('__showEndScene', () => h().showEndScene());
  lua.global.set('__backToMainMenu', () => hOpt()?.backToMainMenu());
  lua.global.set('__playMusic', (id: number) => hOpt()?.playMusic(Number(id)));
  lua.global.set('__changeMMapMusic', (id: number) => {
    const cur = hOpt();
    if (!cur) return;
    if (cur.changeMMapMusic) cur.changeMMapMusic(Number(id));
    else cur.playMusic(Number(id));
  });
  lua.global.set('__playWave', (id: number) => hOpt()?.playWave(Number(id)));
  let timelineSpeed = 1.0;
  lua.global.set('__setTimelineSpeed', (spd: number) => {
    timelineSpeed = Math.max(0.25, Math.min(10, Number(spd) || 1));
  });
  lua.global.set('__waitSec', (sec: number) =>
    h().waitSeconds(Math.max(0.05, Number(sec ?? 0.3) / timelineSpeed))
  );
  lua.global.set('__setRoleFace', (dir: number) => hOpt()?.setRoleFace?.(Number(dir ?? 0)));
  lua.global.set('__playTimeline', (n: string, m: number, mv: boolean, r: string) =>
    hOpt()?.playTimeline?.(String(n ?? ''), Number(m ?? 0), Boolean(mv), String(r ?? ''), timelineSpeed)
  );
  lua.global.set('__playTimelineSimple', (n: string, _hp: boolean, r: string) =>
    hOpt()?.playTimeline?.(String(n ?? ''), 0, false, String(r ?? ''), timelineSpeed)
  );
  lua.global.set('__stopTimeline', (n: string) => hOpt()?.stopTimeline?.(String(n ?? '')));
  lua.global.set('__movePlayer', (t: string, p: string, targetObj?: string) =>
    hOpt()?.movePlayer?.(String(t ?? ''), String(p ?? ''), targetObj ? String(targetObj) : undefined)
  );
  lua.global.set('__switchRoleAnim', (rp: string, ap: string, sc?: string) =>
    hOpt()?.switchRoleAnimation?.(String(rp ?? ''), String(ap ?? ''), sc ? String(sc) : undefined)
  );
  lua.global.set('__fixMapObject', (k: string, v: string) =>
    hOpt()?.fixMapObject?.(String(k ?? ''), String(v ?? ''))
  );
  lua.global.set('__cameraFollow', (objPath: string) => hOpt()?.cameraFollow?.(String(objPath ?? '')));
  lua.global.set('__cameraFollowPlayer', () => hOpt()?.cameraFollowPlayer?.());
  lua.global.set('__walkFromTo', (fromName: string, toName: string) => {
    const cur = hOpt();
    return cur?.walkFromTo ? cur.walkFromTo(String(fromName ?? ''), String(toName ?? '')) : Promise.resolve();
  });

  lua.global.set('__addItem', (id: number, cnt: number, hint: boolean) =>
    hOpt()?.addItem(Number(id), Number(cnt ?? 1), Boolean(hint))
  );
  lua.global.set('__haveItem', (id: number) => hOpt()?.haveItem(Number(id)) ?? false);
  lua.global.set('__useItem', (id: number) => hOpt()?.useItemMatch(Number(id)) ?? false);
  lua.global.set('__join', (id: number, hint: boolean) => hOpt()?.join(Number(id), Boolean(hint)));
  lua.global.set('__leave', (id: number, hint: boolean) => hOpt()?.leave(Number(id), Boolean(hint)));
  lua.global.set('__inTeam', (id: number) => hOpt()?.inTeam(Number(id)) ?? false);
  lua.global.set('__teamIsFull', () => hOpt()?.teamIsFull() ?? false);
  lua.global.set('__teamCount', () => hOpt()?.getTeamMembersCount() ?? 0);
  lua.global.set('__teamTotalLevel', () => hOpt()?.getTeamTotalLevel() ?? 0);
  lua.global.set('__teamMaxLevel', () => hOpt()?.getTeamMaxLevel() ?? 0);
  lua.global.set('__judgeFemale', () => hOpt()?.judgeFemaleInTeam() ?? false);
  lua.global.set('__allLeave', () => hOpt()?.allLeave());
  lua.global.set('__rest', () => hOpt()?.rest());
  lua.global.set('__restFight', () => {
    const cur = hOpt();
    if (!cur) return;
    if (cur.restFight) cur.restFight();
    else cur.rest();
  });
  lua.global.set('__restTeam', () => hOpt()?.restTeam());
  lua.global.set('__zeroAllMp', () => hOpt()?.zeroAllMp());

  lua.global.set('__getMoney', () => hOpt()?.getMoneyCount() ?? 0);
  lua.global.set('__judgeMoney', (n: number) => hOpt()?.judgeMoney(Number(n)) ?? false);
  lua.global.set('__addEthics', (v: number) => hOpt()?.addEthics(Number(v)));
  lua.global.set('__addRepute', (v: number) => hOpt()?.addRepute(Number(v)));
  lua.global.set('__judgeEthics', (r: number, l: number, hVal: number) => hOpt()?.judgeEthics(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeAttack', (r: number, l: number, hVal: number) => hOpt()?.judgeAttack(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeIQ', (r: number, l: number, hVal: number) => hOpt()?.judgeIQ(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeHeal', (r: number, l: number, hVal: number) => hOpt()?.judgeHeal(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeQuanzhang', (r: number, l: number, hVal: number) => hOpt()?.judgeQuanzhang(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeYujian', (r: number, l: number, hVal: number) => hOpt()?.judgeYujian(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeQimen', (r: number, l: number, hVal: number) => hOpt()?.judgeQimen(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeDefence', (r: number, l: number, hVal: number) => hOpt()?.judgeDefence(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeWch', (r: number, l: number, hVal: number) => hOpt()?.judgeWch?.(Number(r), Number(l), Number(hVal)) ?? false);
  lua.global.set('__judgeAttackPoison', (r: number, l: number, hVal: number) =>
    hOpt()?.judgeAttackPoison?.(Number(r), Number(l), Number(hVal)) ?? false
  );
  lua.global.set('__judgeSexual', (s: number) => hOpt()?.judgeSexual(Number(s)) ?? false);
  lua.global.set('__getRoleLevel', (r: number) => hOpt()?.getRoleLevel(Number(r)) ?? 1);
  lua.global.set('__addLevelReturnUper', (r: number, v: number) => {
    const cur = hOpt();
    if (!cur) return 1;
    return cur.addLevelReturnUper ? cur.addLevelReturnUper(Number(r), Number(v)) : cur.getRoleLevel(Number(r));
  });
  lua.global.set('__addExp', (r: number, v: number, hint: boolean) => hOpt()?.addExp(Number(r), Number(v), Boolean(hint)));
  lua.global.set('__addHp', (r: number, v: number, hint: boolean) => hOpt()?.addHp(Number(r), Number(v), Boolean(hint)));
  lua.global.set('__addMp', (r: number, v: number, hint: boolean) => hOpt()?.addMp(Number(r), Number(v), Boolean(hint)));
  lua.global.set('__addAttack', (r: number, v: number) => hOpt()?.addAttack(Number(r), Number(v)));
  lua.global.set('__addDefence', (r: number, v: number) => hOpt()?.addDefence(Number(r), Number(v)));
  lua.global.set('__addSpeed', (r: number, v: number) => hOpt()?.addSpeed(Number(r), Number(v)));
  lua.global.set('__addHeal', (r: number, v: number) => hOpt()?.addHeal(Number(r), Number(v)));
  lua.global.set('__addQuanzhang', (r: number, v: number) => hOpt()?.addQuanzhang(Number(r), Number(v)));
  lua.global.set('__addYujian', (r: number, v: number) => hOpt()?.addYujian(Number(r), Number(v)));
  lua.global.set('__addShuadao', (r: number, v: number) => hOpt()?.addShuadao(Number(r), Number(v)));
  lua.global.set('__addAnqi', (r: number, v: number) => hOpt()?.addAnqi(Number(r), Number(v)));
  lua.global.set('__addQimen', (r: number, v: number) => hOpt()?.addQimen(Number(r), Number(v)));
  lua.global.set('__addWuchang', (r: number, v: number) => hOpt()?.addWuchang(Number(r), Number(v)));
  lua.global.set('__addAptitude', (r: number, v: number) => hOpt()?.addAptitude(Number(r), Number(v)));
  lua.global.set('__addAttackPoison', (r: number, v: number) => hOpt()?.addAttackPoison(Number(r), Number(v)));
  lua.global.set('__addAntiPoison', (r: number, v: number) => hOpt()?.addAntiPoison(Number(r), Number(v)));
  lua.global.set('__addAttr', (r: number, a: string, v: number, d: string) =>
    hOpt()?.addAttr(Number(r), String(a), Number(v), String(d ?? ''))
  );
  lua.global.set('__learnMagic2', (r: number, m: number, n: number) => hOpt()?.learnMagic2(Number(r), Number(m), Number(n ?? 0)));
  lua.global.set('__setOneMagic', (r: number, idx: number, m: number, lv: number) =>
    hOpt()?.setOneMagic(Number(r), Number(idx), Number(m), Number(lv))
  );
  lua.global.set('__setPersonMpPro', (r: number, v: number) => hOpt()?.setPersonMpPro(Number(r), Number(v)));
  lua.global.set('__setSexual', (r: number, v: number) => hOpt()?.setSexual(Number(r), Number(v)));
  lua.global.set('__setOneUsePoi', (r: number, v: number) => hOpt()?.setOneUsePoi(Number(r), Number(v)));
  lua.global.set('__npcGetItem', (r: number, i: number, c: number) => hOpt()?.npcGetItem(Number(r), Number(i), Number(c)));
  lua.global.set('__roleUseItem', (r: number, i: number) => hOpt()?.roleUseItem(Number(r), Number(i)));
  lua.global.set('__roleUnequipItem', (r: number, i: number) => hOpt()?.roleUnequipItem?.(Number(r), Number(i)));

  lua.global.set('__setFlag', (k: string, v: string) => hOpt()?.setFlag(String(k), String(v)));
  lua.global.set('__getFlag', (k: string) => hOpt()?.getFlag(String(k)) ?? '');
  lua.global.set('__setFlagInt', (k: string, v: number) => hOpt()?.setFlagInt(String(k), Number(v)));
  lua.global.set('__getFlagInt', (k: string) => hOpt()?.getFlagInt(String(k)) ?? 0);

  lua.global.set(
    '__modifyEvent',
    (
      sc: number,
      evIdx: number,
      cp: number,
      chg: number,
      iEv: number,
      uEv: number,
      eEv: number,
      p0: number,
      p1: number,
      p2: number,
      x: number,
      y: number,
      z: number
    ) =>
      hOpt()?.modifyEvent(
        Number(sc ?? -2),
        Number(evIdx ?? -2),
        Number(cp ?? -2),
        Number(chg ?? -2),
        Number(iEv ?? -2),
        Number(uEv ?? -2),
        Number(eEv ?? -2),
        Number(p0 ?? -2),
        Number(p1 ?? -2),
        Number(p2 ?? -2),
        Number(x ?? -2),
        Number(y ?? -2),
        Number(z ?? -2)
      )
  );
  lua.global.set('__judgeScenePic', (sc: number, evIdx: number, pic: number) =>
    hOpt()?.judgeScenePic?.(Number(sc ?? -2), Number(evIdx ?? -2), Number(pic ?? 0)) ?? false
  );
  lua.global.set('__judgeEventNum', (evIdx: number, val: number) =>
    hOpt()?.judgeEventNum(Number(evIdx), Number(val)) ?? false
  );
  lua.global.set('__judgePointEventNum', (evIdx: number, targetEv: number, val: number) =>
    hOpt()?.judgePointEventNum(Number(evIdx), Number(targetEv), Number(val)) ?? false
  );
  lua.global.set('__add3EventNum', (sc: number, evIdx: number, v1: number, v2: number, v3: number) =>
    hOpt()?.add3EventNum(Number(sc), Number(evIdx), Number(v1), Number(v2), Number(v3))
  );
  lua.global.set('__checkEventCount', (sc: number, evIdx: number, targetEv: number) =>
    hOpt()?.checkEventCount(Number(sc), Number(evIdx), Number(targetEv)) ?? 0
  );
  lua.global.set('__replaceSceneObj', (sc: string, objPath: string, st: string) =>
    hOpt()?.replaceSceneObject(String(sc ?? ''), String(objPath ?? ''), String(st ?? ''))
  );
  lua.global.set('__openAllScene', () => hOpt()?.openAllScene());
  lua.global.set('__judge14Books', () => hOpt()?.judge14BooksPlaced() ?? false);
  lua.global.set('__askSoftStar', () => h().askSoftStar());
  lua.global.set('__fightForTop', () => {
    const cur = h();
    return cur.fightForTop ? cur.fightForTop() : cur.tryBattle(103).then(() => {});
  });
  lua.global.set('__checkBookAndRepute', () => hOpt()?.checkBookAndRepute() ?? false);
  lua.global.set('__dead', () => hOpt()?.dead());
  lua.global.set('__getMapId', () => Number(hOpt()?.currentSceneId) || 0);
  lua.global.set('__getEventId', () => hOpt()?.currentEventIndex ?? 0);
  lua.global.set('__getRoleConfig', (rid: number) => hOpt()?.getRoleConfig?.(Number(rid)) ?? null);
  lua.global.set('__getItemName', (iid: number) => hOpt()?.getItemName?.(Number(iid)) ?? `物品${iid}`);
  lua.global.set('__encodeJsonStr', (s: unknown) => JSON.stringify(String(s ?? '')));
  lua.global.set('__tryDynamicBattle', (payloadJson: string) => {
    const cur = hOpt();
    if (!cur?.tryDynamicBattle) return Promise.resolve(false);
    try {
      const parsed = JSON.parse(String(payloadJson || '{}'));
      return cur.tryDynamicBattle(parsed);
    } catch {
      return Promise.resolve(false);
    }
  });
  lua.global.set('__autoSave', () => hOpt()?.autoSave?.());

  const useHooks = Boolean(opts?.enableBridgeHooks);
  const dispatchExpr = useHooks
    ? `local function __bridge_call(hookName, ctx, defaultFn)
        if type(__jyx3_dispatch_hook_async) == "function" then
          return __jyx3_dispatch_hook_async(hookName, ctx, defaultFn)
        end
        return defaultFn(ctx)
      end`
    : `local function __bridge_call(_hookName, ctx, defaultFn)
        return defaultFn(ctx)
      end`;

  await lua.doString(`
    ${dispatchExpr}

    function Talk(roleId, content, talkName, talkType)
      return __bridge_call("bridge.talk", {
        roleId = roleId, content = content, talkName = talkName, talkType = talkType
      }, function(c)
        return __talk(c.roleId, c.content, c.talkName, c.talkType):await()
      end)
    end
    function AskBattle()
      return __askYesNo("是否与之过招？"):await()
    end
    function AskJoin()
      return __askYesNo("是否要求加入？"):await()
    end
    function AskRest()
      return __askYesNo("是否休息？"):await()
    end
    function ShowYesOrNoSelectPanel(msg)
      return __askYesNo(msg):await()
    end
    function ShowSelectPanel(roleId, msg, content)
      return __showSelect(roleId, msg, content):await()
    end
    function ShowMessageSelectPanel(msg, yesTxt, noTxt)
      return __showSelect(0, msg, { yesTxt or "是", noTxt or "否" }):await()
    end
    function ShowMessage(msg)
      return __showMessage(msg):await()
    end
    function ShowToast(msg)
      __showToast(msg)
    end
    function ShowEthics()
      return __showEthics():await()
    end
    function ShowRepute()
      return __showRepute():await()
    end
    function WeiShop()
      return __weiShop():await()
    end
    function TryBattle(battleId)
      return __bridge_call("bridge.tryBattle", { battleId = battleId }, function(c)
        return __tryBattle(c.battleId):await()
      end)
    end
    function DarkScence()
      return __darkScene():await()
    end
    function DarkScene()
      return __darkScene():await()
    end
    function LightScence()
      return __lightScene():await()
    end
    function LightScene()
      return __lightScene():await()
    end
    function ScreenVignette(on)
      __screenVignette(on)
    end
    function OpenScene(sceneId)
      return __bridge_call("bridge.openScene", { sceneId = sceneId }, function(c)
        return __openScene(c.sceneId):await()
      end)
    end
    function jyx2_ShowEndScene()
      return __bridge_call("bridge.showEndScene", {}, function()
        return __showEndScene():await()
      end)
    end
    function BackToMainMenu()
      __backToMainMenu()
    end
    function PlayMusic(id)
      __playMusic(id)
    end
    function ChangeMMapMusic(id)
      __changeMMapMusic(id)
    end
    function PlayWave(id)
      __playWave(id)
    end
    function jyx2_Wait(sec)
      return __waitSec(sec):await()
    end

    function AddItem(id, cnt)
      return __bridge_call("bridge.addItem", { itemId = id, count = cnt or 1, showHint = true }, function(c)
        __addItem(c.itemId, c.count, c.showHint)
      end)
    end
    function AddItemWithoutHint(id, cnt)
      return __bridge_call("bridge.addItem", { itemId = id, count = cnt or 1, showHint = false }, function(c)
        __addItem(c.itemId, c.count, c.showHint)
      end)
    end
    function HaveItem(id) return __haveItem(id) end
    function UseItem(id) return __useItem(id) end

    function Join(id)
      return __bridge_call("bridge.join", { roleId = id, showHint = true }, function(c)
        __join(c.roleId, c.showHint)
      end)
    end
    function JoinWithoutHint(id)
      return __bridge_call("bridge.join", { roleId = id, showHint = false }, function(c)
        __join(c.roleId, c.showHint)
      end)
    end
    function Leave(id)
      return __bridge_call("bridge.leave", { roleId = id, showHint = true }, function(c)
        __leave(c.roleId, c.showHint)
      end)
    end
    function LeaveWithoutHint(id)
      return __bridge_call("bridge.leave", { roleId = id, showHint = false }, function(c)
        __leave(c.roleId, c.showHint)
      end)
    end
    function InTeam(id) return __inTeam(id) end
    function TeamIsFull() return __teamIsFull() end
    function GetTeamMembersCount() return __teamCount() end
    function GetTeamTotalLevel() return __teamTotalLevel() end
    function GetTeamMaxLevel() return __teamMaxLevel() end
    function JudgeFemaleInTeam() return __judgeFemale() end
    function AllLeave() __allLeave() end
    function Rest() __rest() end
    function RestTeam() __restTeam() end
    function RestFight() __restFight() end
    function ZeroAllMP() __zeroAllMp() end

    function GetMoneyCount() return __getMoney() end
    function JudgeMoney(n) return __judgeMoney(n) end
    function AddEthics(v)
      return __bridge_call("bridge.addEthics", { delta = v }, function(c)
        __addEthics(c.delta)
      end)
    end
    function AddRepute(v)
      return __bridge_call("bridge.addRepute", { delta = v }, function(c)
        __addRepute(c.delta)
      end)
    end
    function JudgeEthics(r, l, h) return __judgeEthics(r, l, h) end
    function JudgeAttack(r, l, h) return __judgeAttack(r, l, h) end
    function JudgeIQ(r, l, h) return __judgeIQ(r, l, h) end
    function JudgeHeal(r, l, h) return __judgeHeal(r, l, h) end
    function JudgeQuanzhang(r, l, h) return __judgeQuanzhang(r, l, h) end
    function JudgeYujian(r, l, h) return __judgeYujian(r, l, h) end
    function JudgeQimen(r, l, h) return __judgeQimen(r, l, h) end
    function JudgeDefence(r, l, h) return __judgeDefence(r, l, h) end
    function JudgeWCH(r, l, h) return __judgeWch(r, l, h) end
    function JudgeAttackPoison(r, l, h) return __judgeAttackPoison(r, l, h) end
    function JudgeSexual(s) return __judgeSexual(s) end
    function GetRoleLevel(r) return __getRoleLevel(r) end
    function AddExp(r, v) __addExp(r, v, true) end
    function AddExpWithoutHint(r, v) __addExp(r, v, false) end
    function AddLevelreturnUper(r, v) return __addLevelReturnUper(r, v or 1) end
    function AddHp(r, v) __addHp(r, v, true) end
    function AddHpWithoutHint(r, v) __addHp(r, v, false) end
    function AddMp(r, v) __addMp(r, v, true) end
    function AddMpWithoutHint(r, v) __addMp(r, v, false) end
    function AddAttack(r, v) __addAttack(r, v) end
    function AddDefence(r, v) __addDefence(r, v) end
    function AddSpeed(r, v) __addSpeed(r, v) end
    function AddHeal(r, v) __addHeal(r, v) end
    function AddQuanzhang(r, v) __addQuanzhang(r, v) end
    function AddYujian(r, v) __addYujian(r, v) end
    function AddShuadao(r, v) __addShuadao(r, v) end
    function AddAnqi(r, v) __addAnqi(r, v) end
    function AddQimen(r, v) __addQimen(r, v) end
    function AddWuchang(r, v) __addWuchang(r, v) end
    function AddAptitude(r, v) __addAptitude(r, v) end
    function AddAttackPoison(r, v) __addAttackPoison(r, v) end
    function AddAntiPoison(r, v) __addAntiPoison(r, v) end
    function AddAttr(r, a, v, d)
      return __bridge_call("bridge.addAttr", { roleId = r, attrName = a, delta = v, dispName = d or "" }, function(c)
        __addAttr(c.roleId, c.attrName, c.delta, c.dispName)
      end)
    end
    function LearnMagic2(r, m, n) __learnMagic2(r, m, n or 0) end
    function SetOneMagic(r, idx, m, lv) __setOneMagic(r, idx, m, lv) end
    function SetPersonMPPro(r, v) __setPersonMpPro(r, v) end
    function SetSexual(r, v) __setSexual(r, v) end
    function SetOneUsePoi(r, v) __setOneUsePoi(r, v) end
    function NPCGetItem(r, i, c) __npcGetItem(r, i, c or 1) end
    function NPCAddItem(r, i, c) __npcGetItem(r, i, c or 1) end
    function RoleUseItem(r, i) __roleUseItem(r, i) end
    function RoleUnequipItem(r, i) __roleUnequipItem(r, i) end

    function jyx2_SetFlag(k, v) __setFlag(k, tostring(v)) end
    function jyx2_GetFlag(k) return __getFlag(k) end
    function jyx2_SetFlagInt(k, v) __setFlagInt(k, v or 0) end
    function jyx2_GetFlagInt(k) return __getFlagInt(k) end
    function SetFlag(k, v) __setFlag(k, tostring(v)) end
    function GetFlag(k) return __getFlag(k) end
    function SetFlagInt(k, v) __setFlagInt(k, v or 0) end
    function GetFlagInt(k) return __getFlagInt(k) end

    function ModifyEvent(sc, evIdx, cp, chg, iEv, uEv, eEv, p0, p1, p2, x, y, z)
      return __modifyEvent(sc or -2, evIdx or -2, cp or -2, chg or -2, iEv or -2, uEv or -2, eEv or -2, p0 or -2, p1 or -2, p2 or -2, x or -2, y or -2, z or -2)
    end
    function JudgeScenePic(sc, evIdx, pic) return __judgeScenePic(sc or -2, evIdx or -2, pic or 0) end
    function JudgeEventNum(evIdx, val) return __judgeEventNum(evIdx, val) end
    function JudgePointEventNum(evIdx, targetEv, val) return __judgePointEventNum(evIdx, targetEv, val) end
    function Add3EventNum(sc, evIdx, v1, v2, v3) __add3EventNum(sc, evIdx, v1, v2, v3) end
    function jyx2_CheckEventCount(sc, evIdx, targetEv) return __checkEventCount(sc, evIdx, targetEv) end
    function jyx2_ReplaceSceneObject(sc, p, s) __replaceSceneObj(sc, p, s) end
    function OpenAllScene() __openAllScene() end
    function Judge14BooksPlaced() return __judge14Books() end
    function AskSoftStar() return __askSoftStar():await() end
    function jyx2_CheckBookAndRepute() return __checkBookAndRepute() end
    function Dead()
      return __bridge_call("bridge.dead", {}, function()
        __dead()
      end)
    end
    function GetCurrentGameMapid() return __getMapId() end
    function GetCurrentEventID() return __getEventId() end
    function GetImbalancedRandomInt(a, b)
      local lo = a or 1
      local hi = b or 100
      local u = math.random() * math.random()
      return math.floor(lo + u * (hi - lo + 1))
    end
    function jyx2_FixMapObject(k, v) __fixMapObject(k or "", tostring(v or "")) end
    function jyx2_MovePlayer(t, p, target) __movePlayer(t or "", p or "", target) end
    function jyx2_CameraFollow(obj) __cameraFollow(obj or "") end
    function jyx2_CameraFollowPlayer() __cameraFollowPlayer() end
    function jyx2_WalkFromTo(f, t) return __walkFromTo(tostring(f or ""), tostring(t or "")):await() end
    function jyx2_SwitchRoleAnimation(rp, ap, sc) __switchRoleAnim(rp or "", ap or "", sc) end
    function jyx2_StopTimeline(n) __stopTimeline(n or "") end
    function jyx2_SetTimelineSpeed(s) __setTimelineSpeed(s or 1) end
    function jyx2_PlayTimelineSimple(n, hp, r) __playTimelineSimple(n or "", hp or false, r or "") end
    function jyx2_PlayTimeline(n, m, mv, r) __playTimeline(n or "", m or 0, mv or false, r or "") end
    function SetRoleFace(d) __setRoleFace(d or 0) end
    function SetScenceMap() end
    function ChangeScencePic() end
    function PlayAnimation() end
    function WalkFromTo() end
    function ScenceFromTo() end
    function Play2Amination() end
    function instruct_50() end
    function EndAmination() end
    function SetScencePosition2() end
    function instruct_57() end
    function EnterPond() end
    function LeavePond() end
    function FightForTop() return __fightForTop():await() end

    scene_api = {
      Register = function() end,
      SetActive = function(p, a) __replaceSceneObj("", tostring(p or ""), a and "1" or "0") end,
      BindEvent = function(idx, iEv, uEv, eEv)
        if type(idx) == "number" then
          return __modifyEvent(-2, idx, -2, -2, iEv or -2, uEv or -2, eEv or -2, -2, -2, -2, -2, -2, -2):await()
        end
      end,
      Dark = function() return __darkScene():await() end,
      Light = function() return __lightScene():await() end,
      CallOnce = function(k, fn)
        if type(k) == "function" then
          fn = k
          k = "scene_once"
        end
        if __getFlagInt("_once_" .. tostring(k)) == 0 then
          __setFlagInt("_once_" .. tostring(k), 1)
          if fn then fn() end
        end
      end,
      CallOnceWithFlag = function(k, fn)
        if type(k) == "function" then
          fn = k
          k = "scene_once"
        end
        if __getFlagInt(tostring(k)) == 0 then
          __setFlagInt(tostring(k), 1)
          if fn then fn() end
        end
      end,
      GetInt = function(k) return __getFlagInt(tostring(k)) end,
      SetInt = function(k, v) __setFlagInt(tostring(k), v or 0) end,
      GetString = function(k) return __getFlag(tostring(k)) end,
      SetString = function(k, v) __setFlag(tostring(k), tostring(v or "")) end,
      GetBool = function(k) return __getFlagInt(tostring(k)) ~= 0 end,
      SetBool = function(k, v) __setFlagInt(tostring(k), v and 1 or 0) end,
    }

    -- Lightweight JYX2 C#/CS & ConfigMgr compatibility shims (for community/roguelike Lua scripts)
    local function __makeRoleObj(rid)
      local cfg = __getRoleConfig(tonumber(rid) or 0) or {}
      local baseName = cfg.name or ("角色" .. tostring(rid))
      local role = {
        Key = tonumber(rid) or 0,
        Name = baseName,
        Level = tonumber(cfg.level) or 1,
        MaxHp = tonumber(cfg.maxHp) or 120,
        MaxMp = tonumber(cfg.maxMp) or 80,
        Items = { Clear = function() end },
      }
      local wgList = {}
      if cfg.skills then
        for i, sk in ipairs(cfg.skills) do
          wgList[i - 1] = { Key = tonumber(sk.skillId) or 0, Level = ((tonumber(sk.level) or 1) - 1) * 100 }
        end
      end
      role.Wugongs = setmetatable({ Count = cfg.skills and #cfg.skills or 0 }, {
        __index = function(_, k)
          if type(k) == "number" then return wgList[k] end
          return nil
        end
      })
      function role:Clone()
        return __makeRoleObj(self.Key)
      end
      function role:ResetItems() end
      function role:LevelUp()
        self.Level = self.Level + 1
        self.MaxHp = self.MaxHp + 28
        self.MaxMp = self.MaxMp + 16
      end
      function role:LearnMagic(sid)
        local c = self.Wugongs.Count
        wgList[c] = { Key = tonumber(sid) or 0, Level = 100 }
        self.Wugongs.Count = c + 1
      end
      function role:Recover() end
      return role
    end

    Jyx2 = Jyx2 or {}
    Jyx2.ConfigMgr = {
      Item = setmetatable({}, {
        __index = function(_, id) return { Id = tonumber(id) or 0, Name = __getItemName(tonumber(id) or 0) } end
      }),
      Character = setmetatable({}, {
        __index = function(_, id) return __makeRoleObj(tonumber(id) or 0) end
      }),
    }

    CS = CS or {}
    CS.GameConst = CS.GameConst or { MAX_ROLE_LEVEL = 30, MAX_ROLE_HP = 999, MAX_ROLE_MP = 999 }
    CS.Jyx2 = CS.Jyx2 or {}
    CS.Jyx2.GameRuntimeData = {
      Instance = {
        GetRole = function(_, rid) return __makeRoleObj(rid) end
      }
    }
    CS.Jyx2.CsBattleConfig = function()
      return {
        Id = 9999,
        MapScene = "Jyx2Battle_0",
        Exp = 400,
        Music = 22,
        TeamMates = { 0 },
        Enemies = {},
        AutoTeamMates = { -1 },
        DynamicEnemies = {
          _list = {},
          InitForDynamicData = function() end,
          Add = function(self, role) table.insert(self._list, role) end,
        },
        InitForDynamicData = function() end,
      }
    end
    CS.LevelMaster = {
      Instance = {
        OnManuelSave = function() __autoSave() end
      }
    }

    function TryBattleWithConfig(cfg)
      local enemies = {}
      local dyn = (cfg and cfg.DynamicEnemies and cfg.DynamicEnemies._list) or {}
      for _, r in ipairs(dyn) do
        local sks = {}
        local count = (r.Wugongs and r.Wugongs.Count) or 0
        for i = 0, count - 1 do
          local w = r.Wugongs[i]
          if w and w.Key then
            local lv = math.max(1, math.min(10, math.floor((tonumber(w.Level) or 0) / 100) + 1))
            table.insert(sks, string.format('{"skillId":"%s","level":%d}', tostring(w.Key), lv))
          end
        end
        table.insert(enemies, string.format(
          '{"characterId":"%s","level":%d,"maxHp":%d,"maxMp":%d,"skills":[%s]}',
          tostring(r.Key or 1), math.floor(tonumber(r.Level) or 1), math.floor(tonumber(r.MaxHp) or 120), math.floor(tonumber(r.MaxMp) or 80), table.concat(sks, ",")
        ))
      end
      local payload = string.format(
        '{"mapScene":%s,"exp":%d,"music":%d,"enemies":[%s]}',
        __encodeJsonStr((cfg and cfg.MapScene) or "Jyx2Battle_0"),
        math.floor(tonumber(cfg and cfg.Exp) or 400),
        math.floor(tonumber(cfg and cfg.Music) or 22),
        table.concat(enemies, ",")
      )
      return __tryDynamicBattle(payload):await()
    end
  `);
}

/**
 * Executes an unmodified jyx2 Lua script inside Lua 5.4 (wasmoon).
 * Async bridge calls are exposed via `coroutine` / Promise `:await()` wrappers
 * so `Talk()`, `AskBattle()`, `TryBattle()`, `goto ::label::`, etc. work 1:1.
 */
export async function runJyx2LuaScript(
  rawScript: string,
  host: Jyx2LuaBridgeHost
): Promise<void> {
  const script = rawScript.replace(/^\uFEFF/, '');
  const factory = getSharedLuaFactory();
  const lua = await factory.createEngine();

  try {
    await installJyx2LuaBridge(lua, () => host, { enableBridgeHooks: false });
    await lua.doString(script);
  } finally {
    lua.global.close();
  }
}
