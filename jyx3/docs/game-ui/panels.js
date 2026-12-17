/* 评审用的固定物品与弹窗，页面内的选择不会访问游戏或存档。 */
const labels=['攻击','防御','轻功','资质','拳掌','御剑','耍刀','特殊','暗器','医疗','用毒','解毒','抗毒','中毒','品德','声望','武学','互搏'];
const goods=[
 ['金疮药',2,3,'治疗外伤之灵药，可恢复生命。',['生命 +100','内伤 −13']],
 ['青竹解毒丸',2,6,'隋青竹独家配方。',['中毒 −90']],
 ['玉石榴酒',1,1,'塞外美酒。',[]],
 ['培元固本丸',2,2,'促使机体气血舒畅，可恢复生命和内力。',['生命 +100','内力 +100','内伤 −13']],
 ['扫叶剑法',4,1,'莫穿林独门绝学。',['习得 扫叶剑法'],[[5,20]]],
 ['桥风剑法',4,1,'莫桥山庄入门武学。',['习得 桥风剑法'],[[5,20]]],
 ['罗汉拳',4,1,'茶恩寺入门武学。',['习得 罗汉拳'],[[4,20]]],
 ['紫罂毒术',4,1,'曼陀谷入门武学。',['习得 紫罂毒术'],[[10,30],[4,30]]],
 ['烛影剑',3,1,'刘灯剑佩剑。',['攻击 +40'],[[0,30],[5,30]]],
 ['胜马靴',3,1,'莫桥山庄靴子。',['防御 +20','轻功 +20']],
 ['青铜盔甲',3,1,'入门级盔甲。',['防御 +20']],
 ['碧玉头盔',3,1,'绿油油的头盔。',['防御 +66']],
 ['铜钥匙',1,1,'神秘钥匙。',[]],
 ['玉镯子',1,1,'充满秘密的玉镯子。',[]],
 ['雪梨',2,5,'润肺提神，可提升体力。',['体力 +90']],
 ['比武招亲帖',1,1,'用于无际坊比武招亲。',[]],
 ['万烛书苑小钥匙',1,1,'刘灯剑随身携带的钥匙。',[]]
];
const tabs=['全部','道具','消耗品','装备','经书','暗器'];
const ownership={5:1,7:2,9:1,10:3};
const sockets=['武器','防具','修炼'];
const gearList=[[8],[9,10,11],[4,5,6,7]];
const goodsAt=(i,j)=>gearList[j].find(id=>ownership[id]===i);
const partyName=i=>i===0?safe(state.name):models[i].name;
const offer=(id)=>goods[id][1]===4?'修炼':goods[id][1]===3?'装备':'使用';
const attrReq=(idx)=>goods[idx][5]?.map(([k,v])=>labels[k]+' ≥ '+v).join('　')||'无';
const canHold=(i,index)=>(goods[index][5]||[]).every(([k,v])=>models[i].stats[k]>=v);
function memberArt(m){
 const i=state.member;
 return `<div class="person-art">
   <div class="moon"></div>${portrait(m.pid)}
   <div class="pSignature">${seal(i?'同道':'主角')}<h2 class="${partyName(i).length>6?'shorten':''}">${partyName(i)}</h2></div>
   <div class="wear">${sockets.map((k,j)=>{
     const idx=goodsAt(i,j);
     return btn(`${idx!=null?itemPic(idx,60):`<span class="emptyIcon">${icon(['sword','shield','book'][j],31)}</span>`}<div><small>${k}</small><b>${idx!=null?goods[idx][0]:'未选择'}</b>${j===2&&idx!=null?`<span> 0 / ${idx===5?100:200}</span>`:''}</div>${icon('next')}`,'socket:'+j,'wearslot')
   }).join('')}</div>
 </div>`
}
function memberInfo(m){
 return `<div class="person-info">
   <div class="line"><h2>${m.title} <span>·　${m.level} 级</span></h2><span>${m.type}内力</span></div>
   <div class="expLine"><span>经验</span>${meter(m.exp,m.need,'exp')}<em>${m.exp} / ${m.need}</em></div>
   ${vitals(m)}
   <div class="cap">人物属性</div>
   <div class="attrGrid">${labels.map((label,i)=>`<div class="line"><span>${label}</span><b>${m.stats[i]}</b></div>`).join('')}</div>
   <div class="cap">已习武功 <small>${m.arts.length}</small></div>
   <div class="artList">${m.arts.map(([name,lv,key])=>`<div class="hrow">${skillPic(({'0':0,'1':1,'10':2,'30':3,'70':3,'71':2})[key],48)}<b>${name}</b><span class="gap"></span><span class="gold">${lv} 级</span></div>`).join('')}</div>
   <div class="hrow rosterOps">${btn('离队','leave','btn risk')}<span class="gap"></span>${m.stats[9]>=20&&m.tili>=50?btn(icon('heal',22)+'医疗','care:0'):''}${m.stats[11]>=20&&m.tili>=10?btn(icon('leaf',22)+'解毒','care:1'):''}</div>
 </div>`
}
screens.party=()=>`<div class="screen wash party">
 ${gridTitle('侠客','同游',btn(icon('bag')+'背包'+keys('B'),'go:bag','back'))}
 <div class="partyBody">
  <div class="roster"><div class="line"><div class="cap">同行　${models.length} 人</div><div class="hint">${keys('Q')}${keys('E')}</div></div>
   ${models.map((m,i)=>btn(`${avatar(m.pid,73)}<div><div class="line"><b>${partyName(i)}</b><span>${m.level} 级</span></div>
    <div class="barRow"><span>命</span>${meter(m.hp,m.max)}<small>${m.hp}</small></div><div class="barRow"><span>内</span>${meter(m.mp,m.maxmp,'mp')}<small>${m.mp}</small></div><div class="barRow"><span>体</span>${meter(m.tili,100,'tl')}<small>${m.tili}</small></div></div>`,'member:'+i,'rowmate '+(state.member===i?'on':''))).join('')}
  </div>
  ${memberArt(models[state.member])}
  ${memberInfo(models[state.member])}
 </div></div>`;
const filteredGoods=()=>(current==='present'?[16,12,0,13,15]:goods.slice(0,16).map((_,id)=>id)).filter(i=>!state.tab||goods[i][1]===state.tab);
function lootTile(idx){
 const [name,,qty]=goods[idx];
 return btn(`${itemPic(idx,103)}${qty>1?`<span class="quantity">×${qty}</span>`:''}${ownership[idx]!=null?`<small title="由${partyName(ownership[idx])}持有">${icon('party',18)}</small>`:''}<b>${name}</b>`,'loot:'+idx,`lootTile ${idx===state.item?'on':''}`,`aria-pressed="${idx===state.item}"`)
}
function itemDetail(idx){
 if(idx<0)return `<div class="noItems">${icon('bag',60)}<h2>暂无${tabs[state.tab]}</h2><p>切换分类查看其他物品</p></div>`;
 const [name,t,qty,desc,effects,req]=goods[idx],owner=ownership[idx];
 return `<div class="exhibit hit">
    <div class="showcase">${itemPic(idx,235)}${cloud}</div>
    <div class="headline">${seal(t===3?(idx===8?'武器':'防具'):tabs[t])}<h2>${name}</h2><span> × ${qty}</span></div>
    ${flower}<p>${desc}</p>
    <div class="effects">${effects.map(t=>{const [k,v]=t.split(' ');return `<div>${k} <b>${v}</b></div>`}).join('')}</div>
    <div class="conditions">
      ${req?`<div><span>条件</span>${attrReq(idx)}</div>`:''}
      ${t===3||t===4?`<div><span>归属</span>${owner!=null?partyName(owner):'未分配'}</div>`:''}
    </div>
    ${current==='present'?btn('使用物品'+keys('Enter'),'present','cta'):t===1||t===5?`<div class="mute">${t===1?'剧情中使用':'战斗中使用'}</div>`:btn(offer(idx)+keys('Enter'),'useGoods','cta')}
  </div>`
}
screens.bag=()=>`<div class="screen wash bag">
  ${current==='present'?gridTitle('请选择剧情物品','宝箱',cash(),'go:chest'):gridTitle('背包','行囊',cash())}
  <div class="bagBody">
   <div class="inventory">
    <div class="tabrow">${keys('Q')}${tabs.map((t,i)=>btn(t,'tab:'+i,'tab '+(i===state.tab?'on':''))).join('')}${keys('E')}</div>
    <div class="tileBag">${filteredGoods().map(lootTile).join('')}</div>
   </div>
   <div class="stillLife">${itemDetail(state.item)}</div>
  </div></div>`;
screens.present=screens.bag;
function chooseTarget(idx,care){
 const isCare=care!=null;
 const action=isCare?['医疗','解毒'][care]:offer(idx);
 state.pick=isCare?null:0;
 dialog((isCare?'选择'+action+'对象':action+' · '+goods[idx][0]),`<div class="targets">${models.map((m,i)=>{
   const ok=isCare||canHold(i,idx);
   return btn(`${avatar(m.pid,52)}<div class="targetName">${partyName(i)}<small>${m.level} 级</small></div><div>${isCare&&+care===1?'中毒　'+m.stats[13]:'生命　'+m.hp+' / '+m.max}${meter(m.hp,m.max)}</div><div>${ok?icon('ok'):`<span class="warn">条件不足</span>`}</div>`,'target:'+i,'target '+(state.pick===i?'on':''),`data-role-id="${i}"`)
 }).join('')}</div>${!isCare&&goods[idx][5]?`<p class="small">${attrReq(idx)}</p>`:''}`,btn('取消','close')+btn('确定','agreeTarget','cta',isCare?'disabled':''),'picker');
 popup.care=care;popup.idx=idx;
}
function tryGive(i,idx){
 if(!canHold(i,idx)){notice('条件不足 · '+attrReq(idx),'info');return}
 const owner=ownership[idx],item=goods[idx][0];
 if(owner===i)feedback('卸下'+item+' · 操作示意');
 else if(owner!=null)dialog('转交'+item,`目前由 <b class="gold">${partyName(owner)}</b> 持有。<br>要卸下并转交给 ${partyName(i)} 吗？`,btn('取消','close')+btn('确认转交','demonstrate:转交','cta'));
 else feedback(offer(idx)+item+' · 操作示意')
}
Object.assign(actions,{
 demonstrate(verb){feedback(verb+' · 仅演示反馈，未写入游戏')},
 member(i){state.member=+i;redraw()},
 socket(j){
    const i=state.member,slots=gearList[+j].filter(n=>ownership[n]==null||ownership[n]===i);
    dialog('选择'+sockets[+j],`<div class="targets">${slots.map(n=>btn(`${itemPic(n,64)}<div><b>${goods[n][0]}</b><small>${goods[n][4].join('　')}</small></div><div>${ownership[n]!=null?'归属 · '+partyName(ownership[n]):'未分配'}<small>${ownership[n]===i?'卸下':attrReq(n)==='无'?'':'需 '+attrReq(n)}</small></div>${icon('next')}`,'give:'+n,'gearPick')).join('')}</div>`,btn('取消','close'),'picker')
 },
 give(n){tryGive(state.member,+n)},
 leave(){
   if(!state.member){notice('主角不能离开队伍','info');return}
   dialog('离开队伍',`确定让 <b class="gold">${partyName(state.member)}</b> 离开队伍？`,btn('取消','close')+btn('确认离队','demonstrate:离队','btn risk'))
 },
 care(k){chooseTarget(null,+k)},
 tab(k){state.tab=+k;state.item=filteredGoods()[0]??-1;redraw()},
 loot(k){
   state.item=+k;
   $$('.lootTile').forEach(v=>{const on=v.dataset.do==='loot:'+k; v.classList.toggle('on',on);v.setAttribute('aria-pressed',String(on))});
   $('.stillLife').innerHTML=itemDetail(state.item)
 },
 useGoods(){if(current==='present'){actions.present();return}const idx=state.item;if(idx>=0&&[2,3,4].includes(goods[idx][1]))chooseTarget(idx,null)},
 target(j){
   state.pick=+j;
   $$('.target').forEach(el=>el.classList.toggle('on',+el.dataset.roleId===state.pick));
   $('.popfoot .cta').disabled=false
 },
 agreeTarget(){
   const i=state.pick;
   if(i==null)return;
   if(popup.care!=null){feedback(['医疗','解毒'][popup.care]+' · 目标已选，未写入游戏');return}
   tryGive(i,popup.idx)
 }
});

/* 购买、出战、战果 */
const offers=[
 ['青竹补血膏',50,1000,'生命 +200　内伤 −25'],
 ['青竹解毒丸',80,1000,'中毒 −90']
];
function totals(){
 const i=state.shop,[,price,stock]=offers[i],n=state.qty[i],total=n*price,balance=1360-total;
 return `<div class="line"><span>购买数量</span>
    <div class="hrow counter">${btn('−','adjust:-1','btn',`aria-label="减少" ${n<2?'disabled':''}`)}<b>${n}</b>${btn('＋','adjust:1','btn',`aria-label="增加" ${n>=(stock<0?99:stock)?'disabled':''}`)}</div>
   </div>
   <div class="line"><span>共计</span><b class="gold">${total.toLocaleString('en-US')} 两</b></div>
   <div class="line ${balance<0?'warn':''}"><span>${balance<0?'还差':'购后剩余'}</span><b>${Math.abs(balance).toLocaleString('en-US')} 两</b></div>
   ${btn(balance<0?'银两不足':'购买'+keys('Enter'),'purchase','cta',balance<0?'disabled':'')}`
}
screens.shop=()=>`<div class="screen wash shop">
  ${gridTitle('隋仙堂','行商',cash())}
  <div class="market">
   <div class="shelf">
    <div class="cap">在售药品</div>
    <div class="offerRow small"><span>品名</span><span>库存</span><span>单价</span></div>
    ${offers.map(([name,price,n],i)=>btn(`<div class="hrow">${itemPic(i,93)}<b>${name}</b></div><span>${n.toLocaleString('en-US')}</span><span class="gold">${price} 两</span>`,'chooseOffer:'+i,'offerRow '+(i===state.shop?'on':''))).join('')}
    <div class="merchant">${seal('掌柜')}<p>「 ${state.shop===0?'青竹补血膏':'青竹解毒丸'}，隋青竹独家配方。 」</p></div>
    <div class="hint">${keys('↑')} ${keys('↓')} 选择商品　　 ${keys('Q')} ${keys('E')} 调整数量</div>
   </div>
   <div class="stillLife">
    <div class="exhibit hit">
     <div class="showcase">${itemPic(state.shop,211)}${cloud}</div>
     <div class="headline"><h2>${offers[state.shop][0]}</h2></div>${flower}
     <p class="jade">${offers[state.shop][3]}</p>
     <div class="totals">${totals()}</div>
    </div>
   </div>
  </div></div>`;
screens.deploy=()=>`<div class="screen wash deploy">
  ${gridTitle('选择出战人员','列阵',`<b class="deploytotal">已选　<em>${state.deploy.length}</em> / 6 人</b>`)}
  <div class="deployBody">
   <div class="line"><h2>斗曼陀谷弟子</h2><span class="mute">必选侠客无法取消</span></div>
   <div class="deployList">
    ${models.map((m,i)=>{
      const on=state.deploy.includes(i);
      return btn(`<div class="warface">${portrait(m.pid)}</div>
        <div class="badgeState hrow">${icon(!i?'lock':on?'ok':'wait',22)}${!i?'必选':on?'已出战':'待命'}</div>
        <div class="line"><b>${partyName(i)}</b><span>${m.level} 级</span></div>${vitals(m)}`,'select:'+i,'warrior '+(on?'on':''),`aria-pressed="${on}"`)
    }).join('')}
   </div>
   <div class="hrow">${btn('全选','entire')}<span class="gap"></span>${btn('取消','go:walk')}${btn('确认出战'+keys('Enter'),'deployNow','cta')}</div>
  </div>
 </div>`;
const resultNames=['战斗胜利','战斗失利','撤离战场'];
screens.result=()=>`<div class="screen battleEnd r${state.result}" data-do="endDismiss">
  <div class="full endWash"></div>
  ${state.result===0?sparks():''}
  <div class="tabrow outcomes">${['胜利','失利','撤离'].map((x,i)=>btn(x,'outcome:'+i,'tab '+(state.result===i?'on':''))).join('')}</div>
  <div class="finish">
    <div class="closing">斗 曼 陀 谷 弟 子</div>
    <h1>${resultNames[state.result]}${seal(state.result===0?'得胜':state.result===1?'惜败':'暂退')}</h1>
    ${flower}
    ${!state.result?`<div class="rewards">${models.map((m,i)=>`<div class="hrow" style="animation-delay:${i*55}ms">${avatar(m.pid,57)}<b>${m.name}</b><span class="gap"></span><span>获得经验</span><strong>+${i===0?'1032':'1000'}</strong></div>`).join('')}</div>`:`<div class="outcomeText">${state.result===1?'我方全员倒下。':'我方已撤离。'}</div>`}
    ${btn('继续'+keys('Enter'),'go:walk','cta')}
  </div>
 </div>`;
Object.assign(actions,{
 chooseOffer(i){state.shop=+i;redraw()},
 adjust(d){
    const i=state.shop;
    state.qty[i]=Math.max(1,Math.min(offers[i][2]<0?99:offers[i][2],state.qty[i]+(+d)));
    $('.totals').innerHTML=totals()
 },
 purchase(){
    const i=state.shop,n=state.qty[i],sum=offers[i][1]*n;
    if(sum>1360){notice('银两不足','info');return}
    notice('购入示意 · '+offers[i][0]+' × '+n+'　−'+sum+' 两','money')
 },
 select(i){
   if(+i===0){notice('此战必须出战','lock');return}
   if(state.deploy.includes(+i))state.deploy=state.deploy.filter(j=>j!==+i);
   else if(state.deploy.length<6)state.deploy.push(+i);
   redraw()
 },
 entire(){state.deploy=[0,1,2,3];redraw()},
 deployNow(){go('fight');if(state.deploy.length<4)notice('以下战棋演示使用固定的四人局面','info')},
 outcome(i){state.result=+i;elapsed=performance.now();redraw()},
 endDismiss(){if(performance.now()-elapsed>500)go('walk')}
});

/* 系统与结局。音量仅显示模拟值，页面不加载声音。 */
screens.system=()=>`<div class="screen yard sys">
 <div class="full pauseTint"></div>
 <div class="pauseMenu">
   <h1>${seal('行止')}系统</h1>${flower}
   ${['保存游戏','载入游戏','游戏设置','回到主菜单','返回游戏'].map((n,i)=>btn(icon(['save','book','sys','home','back'][i],27)+n+(i===4?keys('Esc'):icon('next',21)),['saves:1','saves:0','go:settings','exit','go:walk'][i],'pauseBtn')).join('')}
   ${btn('控制台 '+keys('&#96;'),'console','back')}
 </div>
</div>`;
const records=[
 ['存档一','万烛书苑','2026.12.17　10:31','莫穿林　七级'],
 ['存档二','莫桥山庄','2026.12.16　18:04','莫穿林　六级'],
 ['存档三'],
 ['自动存档','万烛书苑','2026.12.17　10:25','莫穿林　七级']
];
screens.save=()=>{
 const source=state.returnTo,fromGame=source==='system',writing=fromGame&&state.saving;
 return `<div class="screen wash files">
   ${gridTitle(writing?'保存游戏':'载入游戏','卷宗','','go:'+source)}
   <div class="saveList">
    <div class="line"><h2 class="cap">渡城残魂传</h2>${fromGame?`<div class="tabrow">${btn('保存','saves:1','tab '+(writing?'on':''))}${btn('读取','saves:0','tab '+(!writing?'on':''))}</div>`:''}</div>
    ${records.map(([slot,where,when,who],i)=>{
      if((writing&&i===3)||(!fromGame&&!where))return '';
      return `<div class="fileRow ${!where?'vacant':''}">
       <span class="fileNo">${i===3?icon('rest',41):'0'+(i+1)}</span>
       <b>${slot}</b>
       <div><h3>${where||'尚无存档'}</h3>${where?`<span>${who}</span>`:''}</div>
       <span>${when||''}</span>
       ${btn(writing?'保存':'载入','record:'+i,'btn',!writing&&!where?'disabled':'')}
       ${source==='title'?btn('删除','erase:'+i,'back warn'):''}
       </div>`
    }).join('')}
   </div></div>`
};
function segmented(key,title,arr){
 return `<div class="line settingLine"><b>${title}</b><div class="segments">${arr.map((k,i)=>btn(k,'setting:'+key+':'+i,+state[key]===i?'on':'',`aria-pressed="${+state[key]===i}"`)).join('')}</div></div>`
}
screens.settings=()=>`<div class="screen wash settings">
  ${gridTitle('游戏设置','调校','','go:'+state.returnTo)}
  <div class="prefs">
    <div class="cap">画面</div>
    ${segmented('quality','画面质量',['低','中','高','极致'])}
    ${segmented('camera','镜头视角',['顶视角 · 远','顶视角 · 近','跟随视角'])}
    <div class="hint">大地图固定视角。场景内右键拖拽或 ${keys('Q')} ${keys('E')} 旋转，滚轮缩放。</div>
    <div class="cap">声音</div>
    ${segmented('silent','声音开关',['开启','静音'])}
    ${['背景音乐','动作音效'].map((t,i)=>`<label class="line settingLine"><b>${t}</b><input class="audio" type="range" min="0" max="100" value="${state.sound[i]}" aria-label="${t}"><output>${state.sound[i]}%</output></label>`).join('')}
  </div>
 </div>`;
screens.ending=()=>`<div class="screen land ending" data-do="fast">
  <div class="full sunset"></div>${sparks()}
  <div class="storyEnd">
    <div class="cap">终 章</div><h1>江湖再会${seal('终')}</h1>
    <div class="rule"></div>
    <p>渡城风波已平，你与同伴们踏上新的路。</p>
    <div class="gold">${partyName(0)}　七级　·　声望 0　·　品德 50　·　同行 4 人</div>
    <div class="epilogue">飞雪连天射白鹿，笑书神侠倚碧鸳</div>
    <div id="finishWords">${endingButtons()}</div>
  </div>
</div>`;
function endingButtons(){
 if(!state.endingDone){later(actions.fast,5200);return `<button class="hint" data-do="fast">点击加速显示选项 ${icon('next',18)}</button>`}
 return `<div class="hrow hit">${btn('继续江湖','go:walk','cta')}${btn('回到主菜单','go:title')}</div>`
}
screens.fall=()=>`<div class="screen land ending fall">
  <div class="full sunset"></div>
  <div class="storyEnd">
   <h1>侠客陨落${seal('败')}</h1><div class="rule"></div>
   <p>胜败乃兵家常事，请大侠重新来过！</p>
   <div class="hrow">${btn('读取存档','fallLoad','cta')}${btn('返回标题','go:title')}</div>
  </div></div>`;
Object.assign(actions,{
 saves(writing){state.saving=writing==='1';go('save')},
 record(i){
    const [slot,where]=records[+i];
    if(!state.saving||state.returnTo!=='system'){
       if(where){go('walk');notice('载入示意 · '+slot,'book')}
       return
    }
    if(where)dialog('覆盖存档',slot+'　·　'+where+'<br>确定要替换这份记录吗？',btn('取消','close')+btn('覆盖','demonstrate:覆盖','btn risk'));
    else notice('保存示意 · '+slot+'　未写入游戏','save')
 },
 erase(i){dialog('删除存档','确认删除《渡城残魂传》的'+records[+i][0]+'？<br><span class="warn">删除后无法恢复。</span>',btn('取消','close')+btn('确认删除','demonstrate:删除','btn risk'))},
 setting(key,i){state[key]=+i;redraw();if(key==='silent'&&i==='0')notice('评审稿始终静音','info')},
 exit(){dialog('回到主菜单','未保存的进度会丢失。<br>确定回到主菜单吗？',btn('取消','close')+btn('回到主菜单','go:title','btn risk'))},
 console(){dialog('控制台','<p>命令输入</p><input id="command" autocomplete="off" aria-label="输入命令" placeholder="请输入命令"><p class="small">仅供查看排版，不执行命令。</p>',btn('返回','close')+btn('执行','demoConsole','cta'));$('#command').focus()},
 demoConsole(){feedback('界面演示 · 未执行命令')},
 fast(){if(!state.endingDone&&$('#finishWords')){state.endingDone=true;$('#finishWords').innerHTML=endingButtons()}},
 fallLoad(){go('save');state.returnTo='fall';state.saving=false;redraw()}
});
function handleSheetKey(k){
 const confirm=k==='enter'||k===' ',esc=k==='escape',inc=k==='e'?1:k==='q'?-1:0;
 const up=k==='arrowup',down=k==='arrowdown',num=+k;
 if(document.activeElement?.matches('#canvas button:focus-visible')&&confirm&&!['talk','choice'].includes(current))return false;
 if(current==='party'){
   if(k==='c'){leaveSheet();return true}
   if(inc){actions.member((state.member+inc+models.length)%models.length);return true}
   if(k==='b'){go('bag');return true}
 }
 if(current==='bag'||current==='present'){
   if(current==='bag'&&k==='b'){leaveSheet();return true}
   if(inc){actions.tab((state.tab+inc+tabs.length)%tabs.length);return true}
   if(confirm){actions.useGoods();return true}
   if(k.startsWith('arrow')){
     const list=filteredGoods(),d=up?-4:down?4:k==='arrowleft'?-1:1;
     if(list.length)actions.loot(list[(list.indexOf(state.item)+d+list.length*4)%list.length]);
     return true
   }
 }
 if(current==='shop'){
   const step=k==='arrowleft'?-1:k==='arrowright'?1:inc;
   if(step){actions.adjust(step);return true}
   if(up||down){actions.chooseOffer((state.shop+(up?-1:1)+offers.length)%offers.length);return true}
   if(confirm){actions.purchase();return true}
 }
 if(current==='talk'&&confirm){actions.advance();return true}
 if(current==='choice'){
   if(up||down){switchChoice(state.choice+(up?-1:1));return true}
   if(num>=1&&num<=options.length){actions.pickLine(num-1);return true}
   if(confirm){actions.pickLine(state.choice);return true}
 }
 if(current==='roll'){
   if(k==='r'||k==='x'){actions.reroll();return true}
   if(k==='enter'||k==='z'){go('walk');return true}
 }
 if(current==='create'&&k==='enter'){actions.rename();return true}
 if(current==='cinema'&&(esc||confirm)){go('chest');return true}
 if(current==='chest'){
    if(state.opened&&(confirm||esc)){actions.takeLoot();return true}
    if(confirm){actions.seeChest();return true}
    if(k==='f'&&!state.opened){go('present');return true}
 }
 if(current==='river'&&k==='m'){go('map');return true}
 if(['walk','touch','chest','river'].includes(current)){
   if(confirm&&current!=='river'){go('talk');return true}
   if(k===String.fromCharCode(96)){actions.console();return true}
   if(k==='b'||k==='c'||esc){go(k==='b'?'bag':k==='c'?'party':'system');return true}
 }
 if(current==='deploy'&&k==='enter'){actions.deployNow();return true}
 if(current==='result'&&(esc||confirm)){actions.endDismiss();return true}
 if(current==='system'&&k===String.fromCharCode(96)){actions.console();return true}
 if(current==='map'&&k==='m'){go('river');return true}
 if(current==='ending'&&confirm&&!state.endingDone){actions.fast();return true}
 if(esc){
   const parent={library:'title',create:'title',roll:'create',party:'walk',bag:'walk',shop:'walk',deploy:'walk',map:'river',present:'chest',system:'walk',save:state.returnTo,settings:state.returnTo,touchAim:'touch'}[current];
   if(parent){actions.go(parent);return true}
 }
 return false
}

/* 扩展界面的组件样例。没有脚本执行能力。 */
Object.assign(actions,{
 extraPanel(which){
  const list=which==='1';
  const summary=`<section class="specTitle">
    <div><strong>斗曼陀谷弟子</strong><span>出战　4 / 6 人</span></div>${meter(4,6)}
    <p>行动次序按本次局面的轻功排列。切换至「同行」查看队员。</p>
   </section>
   <div class="specStats">${[['生命','256 / 326'],['内力','152 / 177'],['体力','85 / 100']].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
   <div class="rule"></div>
   <div class="specCards">${skills.slice(1,3).map((sk,i)=>`<div>${skillPic(i+1,64)}<div><b>${sk.name}</b><br>${sk.level} 级　内力 ${sk.mp}</div></div>`).join('')}</div>`;
  const rows=`<div class="specRows">${models.map(m=>`<div class="hrow">${avatar(m.pid,51)}<b>${m.name}</b><span class="gap"></span>${m.level} 级　　轻功 ${m.qg}</div>`).join('')}</div>`;
  dialog('行前札记',`<div class="specHeader">扩展面板示例　·　渡城残魂传</div><div class="tabrow">${btn('概览','extraPanel:0',list?'tab':'tab on')}${btn('同行','extraPanel:1',list?'tab on':'tab')}</div>${list?rows:summary}`,btn('关闭','close')+btn('查看出战','go:deploy','cta'),'customExample')
 }
});
