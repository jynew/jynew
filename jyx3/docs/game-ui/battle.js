/* 曼陀谷单次行动交互样例，棋盘与预估均查 position.js 的固定数据。 */
const {units,turns,paths:routes,areas,skills,tiles,danger}=example;
const origin=units[0].k, moveKeys=Object.keys(routes).map(Number).filter(n=>n!==origin);
const acts=['普通攻击','扫叶剑法','桥风剑法','罗汉拳','用毒','解毒','医疗'];
const isTactic=()=>['fight','move','danger','forecast','touchAim'].includes(current);
let fight;
function initFight(page){
  const aim=page==='forecast'||page==='touchAim',moving=page==='move'||page==='danger';
  fight={phase:aim?'aim':moving?'move':'menu',pos:aim?1012:origin,skill:1,cell:aim?1009:moving?1012:0,
    threats:page==='danger',log:false,speed:1,focus:-1,pin:aim,auto:false,outcome:null};
}
function allyPos(i){return i?units[i].k:fight.pos}
const sameSide=(i,sk)=>sk===4?i>=4:i<4;
const getCenters=()=>{
  if(fight.phase==='move')return moveKeys;
  if(fight.phase!=='aim')return [];
  const opts=turns[fight.pos][fight.skill];
  return fight.skill<4?Object.keys(opts).map(Number):opts;
};
function prediction(){
 const {cell,pos,skill,phase}=fight;
 if(!cell||phase!=='aim')return {zone:[],hits:[]};
 if(skill>3){
    const targets=units.flatMap((u,i)=>allyPos(i)===cell&&sameSide(i,skill)?[[i]]:[]);
    return {zone:[cell],hits:targets};
 }
 const shot=turns[pos][skill][cell];
 if(!shot)return {zone:[],hits:[]};
 return {zone:areas[shot[0]],hits:shot.slice(1)};
}
const coord=(p)=>tiles[p]?.slice(0,2)||[0,0];
const point=(p)=>coord(p).join(',');
function polygon(p,scale=1){
  const a=tiles[p];if(!a)return '';
  return [2,4,6,8].map(i=>[a[0]+(a[i]-a[0])*scale,a[1]+(a[i+1]-a[1])*scale].map(v=>v.toFixed(1)).join(',')).join(' ')
}
function field(cells,color){
  const collection=new Set(cells), fills=[],edge=[];
  for(const k of cells){
    const t=tiles[k];if(!t)continue;
    fills.push(`M${polygon(k)}Z`);
    [-100,1,100,-1].forEach((d,i)=>{
      if(collection.has(k+d))return;
      const a=2+2*i,b=2+2*((i+1)%4);
      edge.push(`M${t[a]},${t[a+1]}L${t[b]},${t[b+1]}`)
    })
  }
  return `<g class="cells ${color}"><path class="tone" d="${fills.join('')}"/>${color==='strike'?`<path fill="url(#hatch)" opacity=".58" d="${fills.join('')}"/>`:''}<path class="outer" d="${edge.join('')}"/><path class="ridge" d="${edge.join('')}"/></g>`
}
function ground(){
  const {phase,pos,cell,threats,skill}=fight;
  const moving=phase==='move',aiming=phase==='aim';
  const active=getCenters(),{zone}=prediction();
  const range=moving?'reachable':skill>4?'support':'castable';
  const base=threats?field(danger,'danger'):'';
  let art=base;
  if(active.length){
    art+=field(active,range);
    if(threats)art+=field(active.filter(v=>danger.includes(v)),'overlap');
    if(aiming&&zone.length)art+=field(zone,skill>4?'saving':'strike');
    if(aiming&&skill===2)art+=`<path class="blocked" d="M${polygon(pos,.92)}Z"/>`;
  }
  if(cell&&tiles[cell]&&(moving||aiming)){
    art+=`<polygon points="${polygon(cell,.94)}" class="tile-gold"/><polygon points="${polygon(cell,.78)}" class="tile-gold thin"/>`;
    if(moving){
      const way=routes[cell]||[],marks=way.slice(1,-1).map(k=>`<circle cx="${coord(k)[0]}" cy="${coord(k)[1]}" r="5.5" fill="#ffffff" stroke="#25211c" stroke-width="2"/>`).join('');
      art+=`<polyline points="${way.map(point).join(' ')}" class="path-bg"/><polyline points="${way.map(point).join(' ')}" class="path-fg" marker-end="url(#arrow)"/>${marks}`;
    }else{
      art+=`<g transform="translate(${point(cell)})"><ellipse rx="16" ry="10" class="reticle"/><path d="M-24 0h14m20 0h14M0-17v10M0 7v10" class="reticle"/></g>`
    }
  }
  return art
}
function hotTiles(scale=1.005){
  const cells=getCenters();
  return cells.map(k=>tiles[k]?`<polygon data-cell="${k}" points="${polygon(k,scale)}"/>`:'').join('');
}
/* 模型跨越后方地格时，优先保留每个格子的中心落点。 */
const centersLayer=()=>`<svg class="centers" viewBox="0 0 1600 900" aria-hidden="true">${hotTiles(.56)}</svg>`;
const defs=`<defs>
  <marker id="arrow" markerWidth="4" markerHeight="4" refX="2.7" refY="2" orient="auto"><path fill="#ffffff" stroke="#191815" stroke-width=".19" d="M.1 .1 3.8 2 .1 3.9 1.2 2Z"/></marker>
  <pattern id="hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(31)"><rect width="3" height="10" fill="#fff7ea" opacity=".62"/></pattern>
  <pattern id="warning" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)"><rect width="3" height="12" fill="#ff9377" opacity=".78"/></pattern>
</defs>`;
function fighters(){
 const {phase,focus}=fight, {hits}=prediction();
 return units.map((u,i)=>{
   const k=allyPos(i),[x,y]=coord(k),active=!i, foe=i>=4;
   const targeted=hits.find(h=>i===h[0]);
   const resolved=fight.outcome?.hits?.find(h=>h[0]===i),dmg=resolved?.[2]||0;
   const trail=dmg?`<em class="lostHp" style="left:${100*(u.hp-dmg)/u.max}%;width:${100*dmg/u.max}%"></em>`:'';
   const bar=targeted?.[1]?`<em style="right:${100-u.hp*100/u.max}%;width:${100*Math.min(u.hp,targeted[1])/u.max}%"></em>`:'';
   return `<div data-unit="${i}" class="man ${active?'actor':''} ${foe?'foe':''} ${targeted?'targeted':''} ${focus===i?'focus':''} ${dmg?'struck':''}" style="left:${x}px;top:${y}px;z-index:${Math.floor(y)};--tall:${[90,104,94,102,99,103][i]}px">
      <div class="feet"></div>
      <img class="figure" alt="${u.name}" src="art/fig-${u.pid}.png">
      <div class="flag">
        ${active||targeted||focus===i?`<span>${foe?(i===4?'甲':'乙'):u.name}</span>`:''}
        <div class="hp-pin"><i></i>${meter(u.hp-dmg,u.max,'',bar+trail)}</div>
      </div>
      ${targeted&&!foe?`<span class="aim-knot">${icon(fight.skill>4?'heal':'sword',19)}</span>`:''}
      ${dmg?`<b class="damage">−${dmg}</b>`:''}
      ${phase==='menu'||getCenters().includes(k)?`<button class="pick-unit" aria-label="${u.name}" data-do="piece:${i}" ${phase!=='menu'?`data-cell="${k}"`:''}></button>`:''}
   </div>`
 }).join('');
}
function orderStrip(){
  return `<div class="orders">${example.order.map((idx,i)=>{
    const u=units[idx],name=idx>=4?u.name+(idx===4?'甲':'乙'):u.name;
    return btn(avatar(u.pid,i?56:67)+`<em>${u.qg}</em>`+(i?'':'<span></span>'),'focus:'+idx,`order ${idx>=4?'enemy':''} ${i===0?'current':''}`,`title="${name} · 轻功 ${u.qg} · 点击定位" aria-label="${name} · 轻功 ${u.qg}"`)
  }).join('')}</div>`
}
function leftUnit(){
 const u={...units[0]},sk=skills[fight.skill];
 if(fight.outcome?.paid&&sk){u.mp-=sk.mp;u.tili-=sk.cost}
 return `<div class="lead">
  <div class="leadface">${avatar(0,110)}</div>
  <div class="leadtext"><div class="hrow"><b>莫穿林</b><span>七级</span>${fight.pos!==origin?'<small>已移动</small>':''}</div>${vitals(u)}</div>
 </div>`
}
function commandList(){
  return `<div class="commands">${[
  fight.pos===origin?['move','移动','mode:move']:['return','撤回移动','undo'],
  ['poison','用毒','art:4'],['leaf','解毒','art:5'],['heal','医疗','art:6'],['bag','物品','combatBag'],['wait','等待','waitTurn'],['rest','休息','restTurn']
  ].map(([ic,label,doit])=>btn(icon(ic,25)+label,doit,'command')).join('')}</div>`
}
function skillLine(){
 return `<div class="arts">${skills.map((sk,i)=>btn(skillPic(i,65)+`<div class="art-copy"><b>${sk.name}</b><small>${sk.level} 级 <i></i> 内力 ${sk.mp}</small></div>`,'art:'+i,'art',`data-skill="${i}" title="${sk.name} · ${sk.level} 级 · 内力 ${sk.mp} · 体力 ${sk.cost} · 射程 ${sk.castRange} · 范围 ${sk.coverSize} · 威力 ${sk.power}"`)).join('')}</div><div id="skillInfo"></div>`
}
function fightFoot(){
 const {phase,cell,skill,pos,outcome}=fight;
 if(phase==='auto')return '<div class="turn-note">自动战斗中　'+btn('切回手动','cancelFight','btn')+'</div>';
 if(phase==='menu')return skillLine();
 if(phase==='done'){
  return `<div class="turn-note"><span>${outcome.text}</span>${btn('再试一次','replay','btn')}${btn('查看战果','go:result','cta')}</div>`
 }
 if(phase==='move'){
   const steps=routes[cell]?.length-1||0;
   return `<div class="turn-note"><div class="path-hint"><b>${steps?`移动 ${steps} 格`:'选择落点'}</b><span>${steps&&danger.includes(cell)?`<i class="warn">${icon('flag',18)}敌方武功可及</i>`:'点选墨色格移动'}</span></div>${btn(keys('Esc')+' 取消','cancelFight','btn')}${btn('移至此处','land','cta',!steps?'disabled':'')}</div>`
 }
 const special=skill>3, n=prediction().hits.length;
 const confirm=special?'确认'+acts[skill]:n?'确认出招':'向空地出招';
 return `<div class="turn-note"><div class="hrow">${special?icon(['poison','leaf','heal'][skill-4],38):skillPic(skill,59)}<div class="art-copy"><b>${acts[skill]} ${special?'':`<small>${skills[skill].level} 级</small>`}</b><small>${special?(skill===4?'选择敌方':'选择我方'):'内力 −'+skills[skill].mp+'　体力 −'+skills[skill].cost}</small></div></div>${btn(keys('Esc')+' 取消','cancelFight','btn')}${btn(confirm,'cast','cta',(!cell||special&&!n)?'disabled':'')}</div>`
}
function impactCard(){
 const {phase,skill,cell,focus,threats,outcome}=fight;
 const {hits}=prediction();
 if(phase==='move'){
   const steps=(routes[cell]||[]).length-1;
   return `<div class="movesheet battlepaper"><div class="cap">${icon('move',24)}移动</div><div class="stepnum"><strong>${steps>0?steps:'—'}</strong> / 5 格</div><div class="rule"></div><p>${steps>0?'落位后可出招':'点选墨色范围内的空格'}</p><small>行动前可撤回移动</small></div>`
 }
 if(phase==='aim'){
   const heading=skill===4?'用毒预判':skill>4?'援护对象':'攻击预判',sk=skills[skill];
   const details=hits.map(([i,dmg])=>{
     const u=units[i],rest=Math.max(0,u.hp-dmg);
     return `<div class="targetrow">
      <div class="hrow">${avatar(u.pid,46)}<b>${u.name}</b><strong>${i===4?'甲':i===5?'乙':''}</strong></div>
      ${dmg!=null?`<div class="line targetvalue"><span>生命</span><div>${u.hp} <i>→</i> <b>约 ${rest}</b></div></div>
      ${meter(rest,u.max,'hp',`<em style="left:${rest*100/u.max}%;width:${(u.hp-rest)*100/u.max}%"></em>`)}
      <div class="line hitval"><span>预估伤害</span><b>约 ${dmg}</b></div>`:`<div class="line targetvalue"><span>生命</span><div>${u.hp} / ${u.max}</div></div>${meter(u.hp,u.max,'hp')}`}
     </div>`
   }).join('');
   const empty=skill>4?'请选择友方侠客':skill===4?'请选择敌方单位':'当前范围内没有敌人';
   return `<div class="prediction battlepaper">
     <div class="line"><h3>${heading}</h3><div class="num-hit">${hits.length} 人</div></div>
     <div class="pred-sub">${acts[skill]} ${sk?` · ${({RHOMBUS:'菱形',LINE:'直线',POINT:'单体'})[sk.type]} · ${sk.type==='LINE'?'延伸 '+sk.coverSize:'射程 '+sk.castRange} 格`:''}</div>
     ${details||`<p class="emptyTarget">${!cell?'选择目标格':empty}</p>`}
     <div class="approx">${skill>3?'按当前行动判定对象':!hits.length?'空放仍会消耗内力和体力':'实际伤害有浮动'}</div>
   </div>`
 }
 if(phase==='done')return `<div class="prediction battlepaper"><h3>本次行动</h3>${(outcome.hits||[]).map(([i,,n])=>`<div class="line hitval">弟子${i===4?'甲':'乙'} <b>−${n}</b></div>`).join('')}<p class="small">已演示一次行动，可重新选格。</p></div>`;
 if(focus>=0){
  const u=units[focus];
  return `<div class="battlepaper focus-detail"><div class="hrow">${avatar(u.pid,52)}<span>${u.name} · ${u.level}级</span></div>${vitals(u)}</div>`
 }
 return '';
}
function keyLegend(){
 const {phase,skill,threats}=fight,items=[];
 if(phase==='move')items.push(['blue','可移动'],['route','移动路径']);
 if(phase==='aim')items.push(['cast',skill===2?'可选方向':'可选落点'],[skill>4?'aid':'zone',skill>4?'援护范围':'作用范围']);
 if(threats)items.push(['threat','敌方武功可及']);
 return items.length?`<div class="key-legend">${items.map(([k,name])=>`<span><i class="${k}"></i>${name}</span>`).join('')}</div>`:'';
}
function cameraOffset(){
 const possible=getCenters().concat(fight.pos);
 const low=Math.max(...possible.filter(v=>tiles[v]).map(v=>Math.max(...tiles[v].filter((n,i)=>i%2))));
 return Math.min(0,720-low)
}
function battlefield(){
 const {phase,log,threats,speed,auto}=fight;
 return `<div class="screen combat ${phase} ${threats?'showThreats':''}">
  <div class="playfield" style="translate:0 ${cameraOffset()}px"><svg id="board" viewBox="0 0 1600 900" aria-hidden="true">${defs}<g id="ground">${ground()}</g><g id="hitgrid">${hotTiles()}</g></svg>
  <div id="fighters">${fighters()}</div>${centersLayer()}</div>
  <div class="full arena-shade"></div>
  <div class="battlehead"><div class="round"><span>壹</span><div><b>斗曼陀谷弟子</b><em>第 1 回合 <i></i> ${phase==='done'?'行动结束':'我方行动'}</em></div></div>
   ${orderStrip()}
   <div class="combat-tools">${btn(icon('eye',23)+'敌方范围','threat',threats?'lit':'',`aria-pressed="${threats}" title="表示当前敌人潜在的移动与武功覆盖"`)}
   ${btn(speed+'×','speed') }${btn(auto?'自动中':'自动 '+keys('E'),'auto',auto?'lit':'')}</div>
  </div>
  ${btn(icon('flag',20)+'投降','surrender','giveup')}
  ${keyLegend()}
  <div id="forecast">${impactCard()}</div>
  ${phase==='menu'?commandList():''}
  <div class="log ${log?'open':''}">${btn(icon('book',19)+'战报 '+icon(log?'down':'next',17),'log')}${log?`<div>【斗曼陀谷弟子】开战！<br>莫穿林先行。${fight.pos!==origin?'<br>已移动 '+(routes[fight.pos].length-1)+' 格。':''}${fight.outcome?'<br>'+fight.outcome.text:''}</div>`:''}</div>
  <div class="battlefoot">${leftUnit()}<div id="ordersMenu">${fightFoot()}</div></div>
 </div>`
}
Object.assign(screens,{fight:battlefield,move:battlefield,danger:battlefield,forecast:battlefield});
function refreshTile(){
 $('#ground').innerHTML=ground();$('#fighters').innerHTML=fighters();
 if(current==='touchAim'){$('#mobileInfo').innerHTML=mobileForecast();return}
 $('#forecast').innerHTML=impactCard();$('#ordersMenu').innerHTML=fightFoot();
}
function showCell(n,pin=false){
 if(!getCenters().includes(n))return;
 if(n===fight.cell&&fight.pin===pin)return;
 fight.cell=n;fight.pin=pin;fight.hovered=!pin;refreshTile()
}
/* 指针滑出可选区后，清除临时估伤。移向侧栏或底栏确认时保留当前结果。 */
document.addEventListener('pointermove',e=>{
 if(!isTactic()||compared||popup||current==='touchAim'||e.pointerType==='touch'||fight.pin||!fight.hovered||!fight.cell)return;
 if(e.target.closest('.playfield')&&!e.target.closest('[data-cell]')&&['aim','move'].includes(fight.phase)){
   fight.cell=0;fight.hovered=false;refreshTile()
 }
});
function clickCell(n){
 if(!getCenters().includes(n))return;
 if(fight.phase==='move'){fight.cell=n;actions.land()}
 else if(fight.pin&&fight.cell===n&&current!=='touchAim'){actions.cast()}
 else showCell(n,true)
}
function endAction(text,hits=[],paid=false){
 fight.phase='done';fight.cell=0;fight.threats=false;fight.pin=false;fight.outcome={text,hits,paid};
 redraw()
}
function chooseSkill(i){
 fight.skill=i;fight.hovered=false;fight.phase='aim';fight.focus=-1;fight.pin=false;
 const valid=getCenters();
 fight.cell=i<4?(valid.sort((a,b)=>turns[fight.pos][i][b].length-turns[fight.pos][i][a].length)[0]||0):(valid.find(k=>units.some((u,j)=>allyPos(j)===k&&sameSide(j,i)))||0);
 if(i===1&&fight.pos===1012)fight.cell=1009;
 redraw()
}
Object.assign(actions,{
 piece(v){
  const k=allyPos(+v);
  if(fight.phase==='aim'&&getCenters().includes(k))clickCell(k);
  else actions.focus(v)
 },
 focus(v){
  const i=+v;
  fight.focus=fight.focus===i?-1:i;
  $('#fighters').innerHTML=fighters();$('#forecast').innerHTML=impactCard();
  if(fight.phase!=='menu')notice(units[i].name+' · 生命 '+units[i].hp+' / '+units[i].max,'eye');
 },
 mode(m){fight.phase=m;fight.hovered=false;fight.cell=m==='move'?1012:0;fight.pin=false;fight.focus=-1;redraw()},
 threat(){fight.threats=!fight.threats;redraw()},
 speed(){fight.speed=3-fight.speed;redraw()},
 log(){fight.log=!fight.log;redraw()},
 auto(){
   if(fight.phase==='done'){actions.replay();return}
   if(fight.auto){actions.cancelFight();return}

   fight.auto=true;fight.phase='auto';fight.cell=0;fight.threats=false;redraw();
   notice('自动战斗演示 · 再按 E 切回手动','spark');
   later(()=>{fight.auto=false;actions.mode('menu')},2200)
 },
 art(index){chooseSkill(+index)},
 undo(){fight.pos=origin;actions.mode('menu');notice('已撤回移动','return')},
 land(){
   const cell=fight.cell;
   if(!moveKeys.includes(cell))return;
   const path=routes[cell];
   fight.pos=cell;fight.threats=false;actions.mode('menu');
   if(!document.body.classList.contains('calm')){
     const duration=Math.min(510,(path.length-1)*100)/fight.speed;
     const [x,y]=coord(cell);
     $('#fighters .actor').animate(path.map(p=>({transform:`translate(${coord(p)[0]-x}px,${coord(p)[1]-y}px)`})),{duration,easing:'ease-in-out'})
   }
 },
 cancelFight(){
  if(fight.phase==='auto'){fight.auto=false;actions.mode('menu');return}
  if(fight.phase==='done'){actions.replay();return}
  if(fight.phase!=='menu'){actions.mode('menu');return}
  if(fight.pos!==origin)actions.undo();else if(fight.focus!==-1){fight.focus=-1;redraw()}
 },
 cast(){
   if(fight.phase!=='aim'||!fight.cell)return;
   const {hits}=prediction(),i=fight.skill;
   if(i>=4&&!hits.length){notice('请选择有效对象','info');return}
   const text=acts[i]+(i>=4?' · '+units[hits[0][0]].name:hits.length?' · 击中 '+hits.length+' 人':' · 未命中');
   endAction(text,hits,i<4)
 },
 surrender(){dialog('退出这场战斗？','投降后将结束本场战斗。',btn('取消','close')+btn('确认投降','retreat','btn risk'))},
 retreat(){go('result');state.result=2;redraw()},
 waitTurn(){endAction('等待 · 让其他侠客先行动')},
 restTurn(){endAction('休息 · 本次行动结束')},
 combatBag(){dialog('战斗物品',`<div class="hrow">${itemPic(0,72)}<b>金疮药 × 3</b><span class="small">自用 · 生命 +100</span></div><div class="hrow">${itemPic(3,72)}<b>培元固本丸 × 2</b><span class="small">自用 · 生命、内力 +100</span></div>`,btn('取消','close')+btn('使用金疮药','take','cta'))},
 take(){endAction('使用金疮药 · 本次行动结束')},
 replay(){go('fight')}
});
document.addEventListener('pointerover',e=>{
 if(!isTactic()||compared||popup||current==='touchAim')return;
 const mark=e.target.closest('[data-cell]');
 if(mark&&e.pointerType!=='touch'&&!fight.pin&&fight.cell!==+mark.dataset.cell)showCell(+mark.dataset.cell);
 const sk=e.target.closest('[data-skill]');
 if(sk&&$('#skillInfo')){
    const s=skills[+sk.dataset.skill];$('#skillInfo').innerHTML=`<b>${s.name}</b>　内力 ${s.mp}　体力 ${s.cost}　射程 ${s.castRange}　范围 ${s.coverSize}　威力 ${s.power}`
 }else if($('#skillInfo'))$('#skillInfo').replaceChildren()
});
document.addEventListener('click',e=>{
 if(!isTactic()||compared||popup)return;
 const mark=e.target.closest('svg [data-cell]');
 if(mark)clickCell(+mark.dataset.cell)
});
document.addEventListener('contextmenu',e=>{
 if(!isTactic()||compared||current==='touchAim'||!e.target.closest('#view'))return;
 e.preventDefault();if(popup){closePopup();return}
 if(fight.phase!=='menu'||fight.pos!==origin)actions.cancelFight()
});
function handleFightKey(k){
 if(!isTactic())return false;
 if(current==='touchAim'&&k==='escape'){go('touch');return true}
 if(k==='escape'){actions.cancelFight();return true}
 if(k==='enter'&&document.activeElement?.matches('#canvas button:focus-visible'))return false;
 if(k==='e'&&current!=='touchAim'){if(fight.auto)actions.cancelFight();else actions.auto();return true}
 if(k===' '||k==='home'){if(current!=='touchAim')actions.focus('0');return true}
 if(k==='enter'&&['move','aim'].includes(fight.phase)){
   if(fight.phase==='move')actions.land();else actions.cast();
   return true
 }
 if(k.startsWith('arrow')&&['move','aim'].includes(fight.phase)){
   const c=fight.cell||fight.pos, points=getCenters().filter(x=>tiles[x]);
   const [dx,dy]=({arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]})[k];
   const [cx,cy]=coord(c);
   const best=points.map(x=>{
     const [px,py]=coord(x),u=px-cx,v=py-cy,dot=u*dx+v*dy;
     return [x,dot<1?Infinity:Math.hypot(u,v)+Math.abs(u*dy-v*dx)*2]
   }).sort((a,b)=>a[1]-b[1])[0];
   if(best&&isFinite(best[1]))showCell(best[0],true);
   return true
 }
 return false
}
