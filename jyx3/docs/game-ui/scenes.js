/* 标题、探索、叙事、移动端对照。沿用 MOD 的人物与地名。 */
const rolls=[
 [74,31,22,23,95,19,30,23,21,35,24,23],
 [79,34,35,25,117,10,30,23,30,35,22,16],
 [78,24,29,26,110,17,30,23,25,25,29,15],
 [72,23,26,33,95,23,30,23,22,23,28,12]
];
const captions=['内力','武力','轻功','防御','生命','医疗','使毒','解毒','拳掌','剑术','刀术','暗器'];
const names=['重新开始','载入游戏','游戏设置'];
const portrait=(id,cls='portrait')=>`<img class="${cls}" alt="" src="${portraits(id)}">`;
const repoLink='<a class="source-code btn" href="https://github.com/jynew/jynew" target="_blank" rel="noopener noreferrer" aria-label="GitHub 开源仓库（新窗口打开）">GitHub ↗</a>';
const homeLinks=()=>`<div class="homeLinks">${repoLink}${btn(icon('back',23)+'群侠传！启动','library')}${btn(icon('book',22)+'更新日志','notes')}</div>`;
const homeLogo=`<img class="brush-title" src="art/title.png" alt="渡城残魂传">`;
screens.title=()=>`<div class="screen land home">
   <div class="ensemble"></div><div class="full silhouette"></div>
   <div class="full foreground"></div>${sparks()}${homeLinks()}
   <div class="titletype">${homeLogo}
     <div class="poem"><i></i>莫桥遗恨　七日破局<i></i>${seal('残魂')}</div>
   </div>
   <div class="mainnav">${names.map((n,i)=>btn(`<i></i><b>${n}</b><em></em>`,['go:create','homeLoad','homeSet'][i])).join('')}</div>
   <div class="copyright">渡城残魂传〈样例 MOD〉　·　版本 1.0.0</div>
 </div>`;
function startPanel(roll){
 const values=rolls[state.roll],last=rolls[(state.roll+rolls.length-1)%rolls.length];
 return `<div class="screen land casting">
  <div class="full tint"></div>${sparks()}
  <div class="create-side">
    ${portrait(0)}
    <span class="hero-circle"></span><div class="hero-sig ${state.name.length>6?'long':''}">${safe(state.name)}${seal('初出')}</div>
  </div>
  <div class="create-box">
   <div class="cap">${roll?'贰　初试身手':'壹　初入江湖'}</div>
   <h1>${roll?'这身功夫，少侠可还满意？':'敢问少侠尊姓大名？'}</h1>
   ${roll?`<div class="talents">${values.map((v,i)=>`<div><span>${captions[i]}</span><b style="animation-delay:${i*12}ms" class="${state.rolled&&v!==last[i]?'rerolled':''}">${v}</b></div>`).join('')}</div>
    <div class="hrow">${btn('再掷一次'+keys('R'),'reroll')}${btn('满意，启程'+keys('Enter'),'go:walk','cta')}</div>`:
    `<div class="rename"><input id="name" value="${safe(state.name)}" maxlength="12" aria-label="角色姓名" autocomplete="off" placeholder="请输入姓名"><span>至多十二字</span></div>
    ${btn('确定'+keys('Enter'),'rename','cta')}`}
  </div>
  ${back(roll?'go:create':'go:title',roll?'改名':'返回')}
 </div>`
}
screens.create=()=>startPanel(false);
screens.roll=()=>startPanel(true);
const movementPad=()=>`<div class="dpad">${['上','右','下','左'].map((k,i)=>btn(icon('next',24),'dpad:'+k,'',`style="--a:${i*90-90}deg" aria-label="${k}"`)).join('')}<i>行</i></div>`;
function navButton(text,key,glyph,doit,touch=false){
 return btn(`<span>${icon(glyph,31)}</span><b>${text}</b>${touch?'':keys(key)}`,doit,'hud-action')
}
function walk(touch=false,place='walk'){
 const chest=place==='chest',world=place==='river';
 return `<div class="screen ${world?'world':chest?'treasure':'yard'} walk ${touch?'phone':''}">
   <div class="full shade"></div>
   <div class="hud-hero">
     ${avatar('0',touch?52:84)}
     <div><div class="line"><b>${safe(state.name)}</b><span>7 级</span></div>
     ${meter(96,1400,'exp')}<div class="line minor"><span>经验</span><span>96 / 1400</span></div></div>
   </div>
   <div class="location"><i></i>${world?'大地图':'万烛书苑'}<i></i></div>
   <div class="hud-nav">
    ${navButton('侠客','C','party','go:party',touch)}
    ${navButton('背包','B','bag','go:bag',touch)}
    ${navButton('系统','Esc','sys','go:system',touch)}
   </div>
   ${touch?movementPad():''}
   ${world?`<div class="coordBox"><div class="compass">${icon('spark',39)}</div><div><small>人物坐标</small><b>145，−43</b></div></div>${btn(`<span>${icon('map',30)}</span><b>地点索引</b>${keys('M')}`,'go:map','interact')}`:
   chest?state.opened?`<div class="spoils"><h3>${seal('入囊')}获得物品</h3>${[['醉灯剑法',1],['银两',800],['青竹补血膏',10],['生生不息丸',20]].map(([name,n],i)=>`<div class="line" style="animation-delay:${i*63}ms">${name}<strong>＋${n}</strong></div>`).join('')}${btn('收起','takeLoot','back')}</div>`:
   `${btn(`<span>${icon('eye',30)}</span><b>查看<i>·</i>宝箱</b>${keys('Space')}`,'seeChest','interact upper')}${btn(`<span>${icon('bag',30)}</span><b>使用物品</b>${keys('F')}`,'go:present','interact')}`:
   btn(`<span>${icon('talk',30)}</span><b>对话<i>·</i>守门弟子</b>${touch?'':keys('Space')}`,'go:talk','interact')}
 </div>`
}
screens.walk=()=>walk(false);
screens.touch=()=>walk(true);
const talkLines=[
 [11,'朱云天','这位兄台，我是莫桥山庄的朱云天，我们想进去找刘掌门打听一些事情。'],
 [0,'莫穿林','此行若能问出些端倪，也不枉我们一路追到万烛书苑。']
];
const options=['前往莫桥山庄','先到茶恩寺','暂且留下'];
function chat(choosing){
 const [id,who,line]=choosing?[0,'莫穿林','接下来要往哪里去？']:talkLines[state.talk];
 const right=id===0;
 return `<div class="screen yard dialogue ${right?'right':''}" ${choosing?'':'data-do="advance"'}>
   <div class="full dimtalk"></div>
   <div class="full fadeTalk"></div>
   <div class="bust">${portrait(id)}</div>
   ${choosing?`<div class="choices">${options.map((x,i)=>btn(keys(i+1)+x+icon('next',19),'pickLine:'+i,`answer ${i===state.choice?'on':''}`,`data-option="${i}"`)).join('')}</div>`:''}
   <div class="words">
    <div class="speaker">${right?safe(state.name):who}${cloud}</div>
    <div class="talk-rule"></div>
    <p>${line}</p>
    <div class="hint">${choosing?keys('↑')+keys('↓')+' 选择　'+keys('Enter')+' 确定':keys('Space')+' 继续 '+icon('down',19)}</div>
   </div>
  </div>`
}
screens.talk=()=>chat(false);screens.choice=()=>chat(true);
function pointList(query){
 return example.places.filter(([p])=>p.includes(query.trim())).map(([name,z,x])=>btn(`<div><b>${name}</b><span>${z} ，${x}</span></div>${icon('next',18)}`,'travel:'+name,'place')).join('')||'<p class="mute">没有匹配的地点</p>'
}
function updateMap(){ $('#places').innerHTML=pointList($('#mapquery').value) }
screens.map=()=>`<div class="screen world chart">
  <div class="full shade"></div>
  <div class="location"><i></i>大地图<i></i></div>
  <section class="ink atlas">
    <div class="line"><h1>江湖地点索引</h1>${back('go:river')}</div>
    <label>${icon('search',24)}<input id="mapquery" type="search" placeholder="搜索地名" aria-label="搜索地名"></label>
    <div id="places">${pointList('')}</div>
    <div class="hint">${keys('M')} 收起索引</div>
  </section>
</div>`;
function mobileForecast(){
 const done=!!fight.outcome,hits=done?fight.outcome.hits:prediction().hits;
 const cards=hits.map(([i,guess,actual])=>{
  const u=units[i],loss=done?actual:guess,post=Math.max(0,u.hp-loss);
  return `<div class="line"><span>弟子 ${i===4?'甲':'乙'}</span><b>${done?'':'约 '}−${loss}</b></div>
   ${meter(post,u.max,'',!done?`<em style="left:${post*100/u.max}%;width:${(u.hp-post)*100/u.max}%"></em>`:'')}`
 }).join('');
 return `<div class="phone-forecast"><h3>${done?'本次行动':'攻击预判'} · ${hits.length} 人</h3>${cards||'<small>范围内没有敌人</small>'}${done?'':`<small>${hits.length?'实际伤害有浮动':'空放也会消耗内力和体力'}</small>`}</div>
 <div class="phone-foot"><div class="hrow">${skillPic(1,45)}<div><b>扫叶剑法</b><small>内力 −24　体力 −3</small></div></div>
 <div class="hrow">${btn(done?'返回':'取消','go:touch')}${btn(done?'再试一次':hits.length?'确认出招':'向空地出招',done?'go:touchAim':'tapStrike','cta')}</div></div>`
}
screens.touchAim=()=>`<div class="screen combat phone touch-aim">
 <div class="mobile-stage">
  <svg id="board" viewBox="0 0 1600 900">${defs}<g id="ground">${ground()}</g><g id="hitgrid">${hotTiles()}</g></svg>
  <div id="fighters">${fighters()}</div>${centersLayer()}
 </div>
 <div class="full arena-shade"></div>
 <div class="phone-top">${avatar(0,52)}<div><b>莫穿林</b>　七级${meter(256,326,'hp')}</div></div>
 <div class="phone-heading">第 1 回合 · ${fight.outcome?'行动结束':'我方'}</div>
 <div id="mobileInfo">${mobileForecast()}</div>
</div>`;
Object.assign(actions,{
 notes(){dialog('更新日志','渡城残魂传 · 样例 MOD<br>版本 1.0.0　／　21 处场景<br>扮演借尸还魂的莫穿林，在七日之内查明真相。',btn('关闭','close','cta'))},
 library(){go('library')},
 homeLoad(){go('save');state.returnTo='title';state.saving=false;redraw()},
 homeSet(){go('settings');state.returnTo='title';redraw()},
 rename(){state.name=$('#name').value.trim()||'莫穿林';state.rolled=false;go('roll')},
 reroll(){state.roll=(state.roll+1)%rolls.length;state.rolled=true;redraw()},
 advance(){if(state.talk===0){state.talk=1;redraw()}else go('choice')},
 pickLine(i){go('walk');notice('已选「'+options[+i]+'」','talk')},
 travel(name){if(name==='万烛书苑')go('walk');else notice('前往'+name+' · 仅预览，不传送','map')},
 dpad(k){notice('向'+k+'移动 · 触控示意','move')},
 tapStrike(){if(fight.phase==='aim')actions.cast()}
});
function switchChoice(i){
 state.choice=(i+options.length)%options.length;
 $$('.answer').forEach((v,j)=>v.classList.toggle('on',j===state.choice))
}
document.addEventListener('pointerover',e=>{
 const choice=e.target.closest('[data-option]');if(choice)switchChoice(+choice.dataset.option)
});
const works=[
 ['渡城残魂传','剧情武侠','七日之内，查清自己死亡的真相。','qige2016 / jynew 社区','sample'],
 ['金庸群侠传 3D 重制版','经典','走遍江湖，寻齐十四部天书。','jynew 开源社区','classic'],
 ['无限肉鸽武侠 DEMO','肉鸽','在无名山谷逐层应战，结交武林同道。','知大虾','roguelike']
];
let work=0;
const banner=key=>key==='classic'?'../../public/assets/jyx2/ui/Login/imagelogo.png':'../../assets/banners/'+key+'-banner.png';
function libraryList(query=''){
 return works.map(([name,kind,,author,key],i)=>(name+kind+author).toLowerCase().includes(query.trim().toLowerCase())?btn(`<img src="${banner(key)}" alt=""><div><b>${name}</b><small>${kind}　·　${author}</small></div>${icon('next')}`,'book:'+i,'libraryItem '+(i===work?'on':'')):'').join('')||'<p class="small">没有匹配的 MOD</p>'
}
function feature(){
 const [name,kind,intro,author,key]=works[work];
 return `<div class="bookArt ${key}"><img src="${banner(key)}" alt="${name}"></div>
   <div class="line"><div><h2>${name}</h2><p>${intro}</p></div>${btn('进入游戏'+icon('step',27),'startWork','cta')}</div>`
}
screens.library=()=>`<div class="screen wash library">
 ${gridTitle('群侠传！启动','江湖',repoLink+btn('创作工具','toolbox','back'),'go:title')}
 <div class="libraryBody">
  <section><h2 class="cap">内置作品</h2><label>${icon('search')}<input id="findWork" type="search" placeholder="搜索 MOD" aria-label="搜索 MOD"></label>
   <div id="bookList">${libraryList()}</div>
   ${btn('分类、收藏与数据源','categories','back')}
  </section>
  <div class="feature">${feature()}</div>
 </div></div>`;
document.addEventListener('input',e=>{if(e.target.id==='findWork')$('#bookList').innerHTML=libraryList(e.target.value)});
Object.assign(actions,{
 book(i){work=+i;$('#bookList').innerHTML=libraryList($('#findWork').value);$('.feature').innerHTML=feature()},
 startWork(){if(!work)go('title');else notice('此稿以《渡城残魂传》演示入场','info')},
 toolbox(){dialog('创作工具','资产中心　·　新建工程　·　导入<br>数据源　·　编辑器<br><span class="small">本轮展示玩家入口，创作工具沿用现有流程。</span>',btn('返回','close'))},
 categories(){dialog('筛选作品','全部　武侠　经典　肉鸽　示例　社区<br>收藏　／　推荐、最近、规模、名称<br><span class="small">来源可选内置、订阅或本地。此稿只演示内置列表。</span>',btn('返回','close'))}
});

screens.river=()=>walk(false,'river');
screens.chest=()=>walk(false,'chest');
screens.cinema=()=>`<div class="screen treasure cinema" data-do="go:chest"><div class="wideTop"></div><div class="wideFoot">${btn('剧情演出中　·　继续'+keys('Space')+icon('next',20),'go:chest','back')}</div></div>`;
Object.assign(actions,{
 seeChest(){dialog(partyName(0),'这箱子似乎被锁上了。',btn('继续','close','cta'))},
 present(){
   const id=state.item;if(id<0)return;
   go('chest');
   if(id===16){state.opened=true;redraw()}
   else notice('已交给剧情判断 · 宝箱没有打开','lock')
 },
 takeLoot(){go('chest');notice('奖励仅作展示 · 未写入游戏','bag')}
});
