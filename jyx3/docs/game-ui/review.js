/* 本地评审稿。只使用静态样例，所有操作都局限在本页。 */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const groups = ['启程','行走','人物与物品','战棋','系统与终局','触屏'];
const pages = [
  ['title', 0, '标题', 'home', '把题字和菜单留在左侧，右侧留给人物。点「重新开始」体验起名与掷点。'],
  ['library', 0, '作品入口', 'store', '启动器只示意玩家选作、搜索与进入。管理和创作工具保持原流程。'],
  ['create', 0, '起名', 'name', '输入姓名或直接确认，保留十二字上限。回车确认，Esc 退回标题。'],
  ['roll', 0, '初始属性', 'roll', '按 R 换一组示例数值。十二项保持原序，只强调发生变化的数值。'],
  ['walk', 1, '探索', 'scene-2', '万烛书苑实景。点击右上入口或用 C、B、Esc。右下动作随附近目标变化。'],
  ['talk', 1, '对话', 'talk', '保留场景和说话人。单击或按空格翻页，第二页示意另一侧头像。'],
  ['choice', 1, '选择', 'choice', '上下键切换，数字键或回车决定。选项独立滚动，长句保留完整。'],
  ['cinema', 1, '剧情等待', 'cinema', '剧情等待时隐藏普通交互。点击画面、空格、回车或 Esc 均可继续到宝箱旁。'],
  ['chest', 1, '宝箱', 'chest', '在万烛书苑同时出现查看和使用物品。空格查看，按 F 选物，尝试一把钥匙。'],
  ['present', 1, '剧情选物', 'chest-use', '样例事件 216。这里直接交给剧情判断，不会选侠客。万烛书苑小钥匙可触发奖励反馈。'],
  ['river', 1, '大地图', 'compass', '假设已取得罗盘，按现有顺序显示人物坐标。点击地点索引或按 M 搜索地名。'],
  ['map', 1, '地点索引', 'map', '取自大地图的 18 个入口，按原顺序列出。试搜「山庄」，点地名仅预演反馈。'],
  ['party', 2, '侠客', 'team', 'Q / E 换人，装备位直接打开对应选择。医疗与解毒只在角色满足条件时出现。'],
  ['bag', 2, '背包', 'bag', '试选烛影剑或金疮药。先看用途、条件与归属，再选择使用者。'],
  ['shop', 2, '商店', 'shop', '上下键选商品，左右键或 Q / E 调数量。核对总价、剩余银两与不足状态。'],
  ['deploy', 3, '出战', 'select', '试着取消可选侠客。必选位保留，人数限制与能否撤离由战斗配置决定。'],
  ['fight', 3, '指令', 'tactic', '试点「移动」或任一武功。头像队列按轻功排列，点击右上的「敌方范围」查看潜在威胁。'],
  ['move', 3, '路径', 'move-70', '移动指针看路线，点墨色格落位。菜单中可撤回移动。白色箭头所示的三步路线适合接扫叶剑法。'],
  ['danger', 3, '敌方范围', 'move-70', '朱砂虚线是敌人本次初始位置出发，移动后使用武功可能触及的范围。斜纹标出与己方移动重合的区域。'],
  ['forecast', 3, '攻击预判', 'aim-70', '已移三格。点「确认出招」看双目标反馈，或改点其他格。右键或 Esc 退回选招，再按一次撤回移动。'],
  ['result', 3, '战果', 'victory', '胜利、失利与撤离共享版式。可切换结果查看排版，奖励明细按游戏返回的文字展示。'],
  ['system', 4, '系统', 'system', '游戏内设置、存读档、控制台与退出确认。Esc 只退一层。'],
  ['save', 4, '存读档', 'saves', '切换保存与读取。读取时才显示已有的自动档，空档不提供读取。'],
  ['settings', 4, '设置', 'setting', '切换画质、镜头，拖动音量滑块。演示全程静音，不会修改游戏设置。'],
  ['ending', 4, '终章', 'ending', '剧情终章与战斗结果分开呈现。摘要、声望、品德与同行人数随存档变化。'],
  ['fall', 4, '陨落', 'fall', '保留当前 MOD 的读档和返回标题入口。空存档时说明可选操作。'],
  ['touch', 5, '横屏探索', null, '以 844 × 390 横屏为例。拇指区保留四向移动和情境动作，不依赖鼠标悬停。'],
  ['touchAim', 5, '横屏选格', null, '点按锁定并显示双目标预估，用右下按钮确认。试点不同地格切换目标，再点右下确认。'],
];
const screens = {};
const models = example.actors;
const byPage = id => pages.find(t=>t[0]===id) || pages[0];
const safe = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const imgs = '../../public/assets/jyx2/sample-head/';
const portraits = id=>imagesMap[id]||imgs+id+'.png';
const imagesMap = {};
const paths = {
  next:'M8 4l8 8-8 8',back:'M16 4l-8 8 8 8',down:'M4 8l8 8 8-8',close:'M5 5l14 14M19 5L5 19',ok:'M3 12l6 6L21 6',
  sword:'M3 21l6-6m-4-3 7 7M8 14 17 3l5-1-1 5-11 9M14 10l5-5',
  home:'M2 10 12 2l10 8-2 1H4Zm3 3v7h14v-7m-9 7v-5h4v5',
  party:'M3 9c4-1 6-5 9-6 3 1 5 5 9 6l-2 1H5Zm4 1c0 8 10 8 10 0M3 21q3-5 6-5l3 4 3-4q4 0 6 5M12 3V1',
  bag:'M9 8 7 3l5 1 5-1-2 5m-6 0C4 12 1 19 7 21q5 2 10 0c6-2 3-9-2-13Zm-1 0 8-1 4 3m-6 1 2 5m-4-4-3 3 3 3 3-3Z',
  sys:'M3 5h18M3 12h18M3 19h18M8 3v4m8 3v4m-8 3v4',
  book:'M4 3h15v17H4Q2 12 4 3Zm4 0v17m3-13h5m-5 4h3M2 7h3M2 16h3',
  money:'M3 8q9 5 18 0l-2 8-4 3H9l-4-3Zm4 1c1-7 9-7 10 0M8 15q4 2 8 0',
  lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  move:'M2 12h20M12 2v20M2 12l3-3m-3 3 3 3m14-6 3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3',
  leaf:'M3 21C5 10 8 5 21 3c-1 11-4 16-15 15Zm2-2 10-10m-6 6 6-1',
  heal:'M3 9h6V3h6v6h6v6h-6v6H9v-6H3Z',
  poison:'M8 3h8M9 3v5c-2 2-4 4-4 8a7 5 0 0 0 14 0c0-4-2-6-4-8V3M6 13q3-2 6 0t6 0m-9-6h6',
  wait:'M4 3h16M4 21h16M7 3c0 7 4 7 5 9 1-2 5-2 5-9M7 21c0-6 3-7 5-9 2 2 5 3 5 9',
  rest:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12ZM17 3v7m-3-3h7',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 8v.2m0 3V16',
  flag:'M5 22V3c5-4 9 4 15 1v9c-6 3-10-5-15-1',
  save:'M5 2h12l4 4v15H3V2ZM7 2v7h9V2M7 21v-8h10v8',
  talk:'M4 3h16l2 3v10H11l-6 5v-5H2V5ZM7 8h10M7 12h7',
  step:'M2 12h20m-7-7 7 7-7 7',shield:'M12 2 20 5v7q-1 6-8 10-7-4-8-10V5Zm0 1v18',
  map:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3Zm7-3v17m6-14v17',
  eye:'M2 12q10-15 20 0-10 15-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  return:'M9 4 2 11l7 7m-7-7h13a6 6 0 0 1 0 12',
  spark:'M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z'
};
function icon(which,size=''){
  return `<svg aria-hidden="true" class="icon" ${size?`style="width:${size}px;height:${size}px"`:''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[which]}"/></svg>`;
}
const keys = s=>`<kbd>${s}</kbd>`;
const btn = (text,action,cls='btn',extra='')=>`<button type="button" class="${cls}" data-do="${action}" ${extra}>${text}</button>`;
const seal = s=>`<i class="seal">${s}</i>`;
const avatar = (id,size)=>`<span class="avatar" style="width:${size}px;height:${size}px"><img src="${portraits(id)}" alt=""></span>`;
const flower = '<div class="flourish"><i></i></div>';
const cloud = `<svg viewBox="0 0 128 40" class="cloud" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M0 30h55c32 0 45-9 31-14-6-2-12 3-7 5s14-7 8-13c-8-8-22-4-28 6-9-4-20-2-24 4s-5 8-21 8M50 22c11-8 13 4 20-6S81 9 78 12M28 34h52c14 0 16-10 22-7s-3 6-5 3c-4-7 6-16 13-9s3 13 17 13M63 38h64"/></svg>`;
const sparks=()=>`<div class="glow">${Array.from({length:20},(_,j)=>`<i style="left:${j*73%98+1}%;top:${40+j*9%62}%;animation-delay:-${j*4.043%6}s;animation-duration:${5+j%4}s"></i>`).join('')}</div>`;
const meter=(val,max,cls='',extra='')=>`<span class="meter ${cls}"><i style="width:${Math.max(0,Math.min(100,val*100/max))}%"></i>${extra}</span>`;
const vitals=m=>`<div class="vitals">${[['生命',m.hp,m.max,'hp'],['内力',m.mp,m.maxmp,'mp'],['体力',m.tili,100,'tl']].map(([k,v,x,c])=>`<div class="vital"><span>${k}</span>${meter(v,x,c)}<em><b>${v}</b> / ${x}</em></div>`).join('')}</div>`;

function chestKey(sz){
 return `<svg aria-hidden="true" width="${sz}" height="${sz}" viewBox="0 0 140 140" class="chestKey">
  <g transform="rotate(38 70 70)" stroke-linecap="round" stroke-linejoin="round">
    <path d="M67 50V116H76V109H84V100H77V96H86V88H76V48Z" stroke="#171615" stroke-width="3" fill="#77736a"/>
    <path d="M70 64V112M71 93H81M73 104H80" stroke="#f9f5ed" stroke-width="1.4" fill="none"/>
    <path d="M69 17q-8-12-16-3T56 27l12 1M55 18Q19 38 44 71" stroke="#3b3731" fill="none" stroke-width="3"/>
    <path d="M45 64Q31 79 48 107L64 110Q44 90 52 64Z" fill="#a32b24" stroke="#5b251f" stroke-width="2"/>
    <path d="M47 70Q40 88 55 106M49 70Q44 88 60 108" stroke="#df7862" fill="none" stroke-width="1.4"/>
    <path d="M43 64H54M43 68H52" stroke="#473e34" stroke-width="4"/>
    <path d="M70 15L94 36 70 59 47 36Z M70 25L58 36 70 48 83 36Z" stroke="#161512" stroke-width="3" fill-rule="evenodd" fill="#87827b"/>
    <path d="M51 36L70 19 89 36M61 42L70 51 80 42" fill="none" stroke="#f5f2e9" stroke-width="1.7"/>
    <path d="M63 57H79M64 62H78" stroke="#1b1815" stroke-width="4"/>
  </g></svg>`
}
const itemPic=(idx,sz=78,n=4)=>idx===16?chestKey(sz):`<span class="${n===4?'lootpic':'skillpic'}" style="--size:${sz}px;--pos:${(idx%n)*100/(n-1)}% ${Math.floor(idx/n)*100/(n-1)}%"></span>`;
const skillPic=(i,sz=64)=>itemPic(i,sz,2);
const back=(act='go:walk',label='返回')=>btn(icon('back')+label+keys('Esc'),act,'back');
const gridTitle=(name,tag,extra='',act='go:walk')=>`<header class="screenhead"><div class="hrow">${seal(tag)}<h1>${name}</h1>${cloud}</div><div class="hrow">${extra}${back(act)}</div></header>`;
const cash=(total=1360)=>`<div class="money hrow">${icon('money',32)}<b>${total.toLocaleString('en-US')}</b> 两</div>`;
let current='title', compared=false, elapsed=0, pending=[], popup=null;
const state={hudSource:'walk',name:'莫穿林',roll:0,member:0,item:0,tab:0,shop:0,qty:[1,1],choice:0,talk:0,deploy:[0,1,2,3],result:0,saving:true,quality:2,camera:0,sound:[45,60],returnTo:'system',pick:null,silent:1,endingDone:false};
function leaveSheet(){
  if(['bag','party','system'].includes(current))go(state.hudSource||'walk');
  else go('walk')
}
const actions={go(id){if(id==='walk'&&['bag','party','system'].includes(current))leaveSheet();else go(id)},close:closePopup};
function later(fn,t){pending.push(setTimeout(fn,t))}
function resetTimers(){pending.forEach(clearTimeout);pending=[]}
function notice(msg,ico='ok'){
  const el=document.createElement('div');el.className='toast';el.innerHTML=icon(ico)+safe(msg);
  const area=$('#toasts');if(area.childElementCount>1)area.firstChild.remove(); area.append(el);
  later(()=>el.remove(),2250)
}
function closePopup(){
 const source=popup?.source;popup=null;$('#over').replaceChildren();
 if(source?.isConnected)source.focus({preventScroll:true})
}
function dialog(title,body,buttons,cls=''){
  popup={title,source:popup?.source||document.activeElement};$('#over').innerHTML=`<div class="scrim"><section class="ink pop ${cls}" role="dialog" aria-modal="true" aria-label="${safe(title)}"><h2>${title}</h2>${flower}<div class="popbody">${body}</div><div class="popfoot">${buttons}</div></section></div>`;
  $('#over button:not(:disabled)')?.focus({preventScroll:true})
}
function feedback(text){closePopup();notice(text)}
function resize(){
  const width=current.startsWith('touch')?844:1600, height=width===844?390:900;
  const box=$('#viewer').getBoundingClientRect(),scale=Math.min(box.width/width,box.height/height);
  Object.assign($('#frame').style,{width:width*scale+'px',height:height*scale+'px'});
  Object.assign($('#canvas').style,{width:width+'px',height:height+'px',transform:`scale(${scale})`});
}
function fullscreen(yes){document.body.classList.toggle('preview',yes);$('#unexpand').hidden=!yes;resize()}
function compare(value){
  const ref=byPage(current)[3];
  compared=!!(value&&ref);
  $('#compare').disabled=!ref;
  $('#compare').textContent=compared?'回到新稿':'对照现版';
  $('#compare').setAttribute('aria-pressed',String(compared));
  $('#before').hidden=!compared;
  if(compared)$('#before img').src='evidence/'+ref+'.jpg';
}
function redraw(){
  resetTimers();closePopup();$('#toasts').replaceChildren();
  $('#view').innerHTML=screens[current]();
  if(current==='create')$('#name').focus({preventScroll:true});
  if(current==='map')$('#mapquery').addEventListener('input',updateMap);
  if(current==='settings')$$('.audio').forEach((el,i)=>el.oninput=()=>{state.sound[i]=+el.value;el.nextElementSibling.textContent=el.value+'%'});
}
function go(id,keepHash=false){
  const [page,g,,,copy]=byPage(id);current=page;elapsed=performance.now();compare(false);
  const p=pages.findIndex(v=>v[0]===current);
  $('#chapters').innerHTML=groups.map((name,i)=>btn(name,'go:'+pages.find(t=>t[1]===i)[0],'',`aria-pressed="${i===g}"`)).join('');
  $('#sheets').innerHTML=pages.filter(t=>t[1]===g).map(([key,,name])=>btn(name,'go:'+key,'',`aria-pressed="${key===current}"`)).join('');
  $('#count').textContent=`${String(p+1).padStart(2,'0')} / ${pages.length}`;
  $('#note').innerHTML=`<b>交互样稿 · 不写入游戏</b>${copy}${page==='title'?btn('查看 MOD 面板示例','extraPanel:0','review-demo'):''}`;
  if(!keepHash && location.hash!=='#'+page)history.replaceState(null,'','#'+page);
  if(['fight','move','danger','forecast','touchAim'].includes(page))initFight(page);
  if(page==='talk')state.talk=0;
  if(page==='choice')state.choice=0;
  if(page==='bag'||page==='present'){state.tab=0;state.item=page==='bag'?0:16}
  if(page==='chest')state.opened=false;
  if(page==='river'||page==='chest'||page==='walk'||page==='touch')state.hudSource=page;
  if(page==='save'||page==='settings')state.returnTo='system';
  if(page==='deploy')state.deploy=[0,1,2,3];
  if(page==='shop'){state.shop=0;state.qty=[1,1]}
  if(page==='result')state.result=0;
  if(page==='ending')state.endingDone=false;
  resize();redraw();
  $('#sheets [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function flip(step){go(pages[(pages.findIndex(t=>t[0]===current)+pages.length+step)%pages.length][0])}
function act(str,e){
  const [a,...args]=str.split(':');
  if(actions[a])actions[a](...args);
  else notice(str,'info')
}
function startReview(){
  const setCalm = c=>{document.body.classList.toggle('calm',c);$('#calm').setAttribute('aria-pressed',String(c));$('#calm').textContent=c?'恢复动效':'减弱动效'};
  setCalm(matchMedia('(prefers-reduced-motion:reduce)').matches);
  $('#calm').onclick=()=>setCalm(!document.body.classList.contains('calm'));
  $('#prev').onclick=()=>flip(-1);$('#next').onclick=()=>flip(1);
  $('#expand').onclick=()=>fullscreen(true);$('#unexpand').onclick=()=>fullscreen(false);
  $('#compare').onclick=()=>compare(!compared);
  document.addEventListener('click',e=>{
    if(e.target.closest('#before')){compare(false);return}
    const hit=e.target.closest('[data-do]');if(!hit||hit.disabled)return;
    if(!hit.closest('#canvas')&&hit.dataset.do.startsWith('go:')){go(hit.dataset.do.slice(3));return}
    if(!compared)act(hit.dataset.do,e)
  });
  window.addEventListener('hashchange',()=>go(location.hash.slice(1),true));
  window.addEventListener('resize',resize);
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return;
    const k=e.key.toLowerCase(),input=e.target.matches('input,textarea');
    if(input&&k!=='escape'&&k!=='enter')return;
    if(k==='v'&&!input&&!e.repeat){fullscreen(!document.body.classList.contains('preview'));return}
    if(e.repeat&&['enter',' ','escape'].includes(k)){e.preventDefault();return}
    if(k==='pageup'||k==='pagedown'){e.preventDefault();flip(k==='pageup'?-1:1);return}
    if(compared){if(k==='escape'||k===' '){e.preventDefault();compare(false)}return}
    if(popup){
      if(k==='escape'){e.preventDefault();closePopup()}
      if(k==='enter'&&$('#command')){e.preventDefault();actions.demoConsole();return}
      if((k==='enter'||k===' ')&&popup?.idx!==undefined&&!e.target.matches('.popfoot button:focus-visible')){e.preventDefault();actions.agreeTarget();return}
      if(k==='tab'){const f=$$('#over button:not(:disabled),#over input'),i=f.indexOf(document.activeElement);e.preventDefault();f[(i+f.length+(e.shiftKey?-1:1))%f.length]?.focus()}
      return
    }
    if(e.target.matches('#review button,#reviewfoot button')&&['enter',' '].includes(k))return;
    if(handleSheetKey(k)||handleFightKey(k))e.preventDefault();
    else if(k==='arrowleft'||k==='arrowright'){e.preventDefault();flip(k==='arrowleft'?-1:1)}
    else if(k==='escape'&&document.body.classList.contains('preview'))fullscreen(false)
  });
  fullscreen(new URLSearchParams(location.search).get('full')==='1');
  go(location.hash.slice(1)||'title',true)
}
