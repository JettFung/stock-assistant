// ===== KEYBOARD AVOIDANCE (iOS Safari + Android Chrome) =====
(function(){
  if(window.visualViewport){
    window.visualViewport.addEventListener('resize',function(){
      var focused=document.activeElement;
      if(focused&&(focused.tagName==='INPUT'||focused.tagName==='TEXTAREA')){
        setTimeout(function(){focused.scrollIntoView({behavior:'smooth',block:'center'});},150);
      }
    });
  } else {
    var orig=window.innerHeight;
    window.addEventListener('resize',function(){
      if(window.innerHeight<orig*0.75){
        var focused=document.activeElement;
        if(focused&&(focused.tagName==='INPUT'||focused.tagName==='TEXTAREA')){
          setTimeout(function(){focused.scrollIntoView({behavior:'smooth',block:'center'});},100);
        }
      }
    });
  }
})();

// ===== FIREBASE =====
const firebaseConfig={apiKey:"AIzaSyDummy-replace-with-your-key",authDomain:"your-project.firebaseapp.com",databaseURL:"https://your-project-default-rtdb.firebaseio.com",projectId:"your-project",storageBucket:"your-project.appspot.com",messagingSenderId:"0",appId:"0"};
let firebaseReady=false,firebaseAuth=null,firebaseDB=null,currentUser=null;
function initFirebase(){try{if(typeof firebase==='undefined')return;if(firebaseConfig.apiKey.includes('Dummy'))return;firebase.initializeApp(firebaseConfig);firebaseAuth=firebase.auth();firebaseDB=firebase.database();firebaseReady=true;firebaseAuth.onAuthStateChanged(u=>{currentUser=u;if(document.getElementById('page-settings').classList.contains('active'))renderSettingsPage();if(u)syncFromCloud();});}catch(e){}}

// ===== DATA =====
let DB={holdings:{},logs:[],watchlist:[],settings:{refreshInterval:10,theme:'dark',aiApiKey:'',aiModel:'deepseek-chat'}};
let liveData={},refreshTimer=null,currentChartCode='';
let lastSearchValue=''; // persist search input
let lastPieData=null,lastPieTotal=0; // avoid pie flicker
const P=3;

function fmt(v){return v.toFixed(P)}
function save(){localStorage.setItem('stock_db',JSON.stringify(DB));if(currentUser&&firebaseReady)syncToCloud();}
function load(){try{var d=localStorage.getItem('stock_db');if(d)DB=JSON.parse(d);}catch(e){}if(!DB.settings)DB.settings={refreshInterval:10,theme:'dark'};if(!DB.watchlist)DB.watchlist=[];if(!DB.settings.aiApiKey)DB.settings.aiApiKey='';if(!DB.settings.aiModel)DB.settings.aiModel='deepseek-chat';}
load();

// ===== THEME =====
function applyTheme(t){
  document.body.setAttribute('data-theme',t||'dark');
  DB.settings.theme=t;
  var meta=document.querySelector('meta[name="theme-color"]');
  if(meta) meta.content=t==='light'?'#f2f2f7':'#000000';
  var sbMeta=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if(sbMeta) sbMeta.content=t==='light'?'default':'black-translucent';
}
function toggleTheme(){var n=DB.settings.theme==='dark'?'light':'dark';applyTheme(n);save();renderSettingsPage();}

// ===== TOAST =====
function toast(m){var t=document.getElementById('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2000);}

// ===== TABS =====
const TABS=['market','holdings','settings'];
const TAB_TITLES={market:'行情',holdings:'持仓',settings:'设置'};

function switchTab(name){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.tab-item').forEach(t=>t.classList.remove('active'));
  document.getElementById('page-'+name).classList.add('active');
  document.querySelectorAll('.tab-item')[TABS.indexOf(name)].classList.add('active');
  document.getElementById('nav-title').textContent=TAB_TITLES[name];
  var btn=document.getElementById('nav-action');
  if(name==='holdings') btn.innerHTML='<span style="display:inline-flex;align-items:center;gap:10px"><span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--fill2);color:var(--text);font-size:16px;cursor:pointer" onclick="openAiModal()">🤖</span><span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--accent);color:#fff;font-size:20px;font-weight:500;line-height:1;cursor:pointer" onclick="showAddModal()">+</span></span>';
  else btn.innerHTML='';
  if(name==='holdings'){refreshHoldings().then(()=>renderHoldings());}
  if(name==='settings')renderSettingsPage();
  if(name==='market')refreshMarket();
}

// ===== TENCENT API =====
function normalizeCode(c){c=c.trim().toLowerCase().replace(/\s/g,'');if(/^\d{5}$/.test(c))return'hk'+c;if(/^(sh|sz|hk)\d+$/.test(c))return c;if(/^6\d{5}$/.test(c))return'sh'+c;if(/^[03]\d{5}$/.test(c))return'sz'+c;if(/^[48]\d{5}$/.test(c))return'sz'+c;return c;}

function fetchQuote(codes){
  return new Promise(resolve=>{
    if(!codes||!codes.length){resolve({});return;}
    var url='https://qt.gtimg.cn/q='+codes.join(',')+'&_='+Date.now();
    var s=document.createElement('script');s.src=url;
    s.onerror=()=>{try{document.head.removeChild(s)}catch(e){}resolve({});};
    s.onload=()=>{
      var r={};codes.forEach(c=>{var v='v_'+c;if(window[v]){var p=window[v].split('~');if(p.length>30)r[c]={market:p[0],code:p[2],name:p[1],price:+p[3]||0,prevClose:+p[4]||0,open:+p[5]||0,high:+p[33]||+p[41]||0,low:+p[34]||+p[42]||0,volume:p[6],change:+p[31]||0,changePct:+p[32]||0,time:p[30]||''};try{delete window[v]}catch(e){}}});
      try{document.head.removeChild(s)}catch(e){}resolve(r);
    };document.head.appendChild(s);
  });
}

function fetchKlineData(code,period,num){
  return new Promise(resolve=>{
    var x=new XMLHttpRequest();
    x.open('GET','https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='+code+','+period+',,,'+num+'&_='+Date.now());
    x.onload=function(){try{var j=JSON.parse(x.responseText),d=j.data[code],k=period==='week'?'week':period==='month'?'month':'day';var l=d[k]||d['qfq'+k]||[];resolve(l.map(i=>({date:i[0],open:+i[1],close:+i[2],high:+i[3],low:+i[4]})));}catch(e){resolve([]);}};
    x.onerror=()=>resolve([]);x.send();
  });
}

// ===== PULL TO REFRESH =====
let pullStartY=0,pulling=false;
function initPullRefresh(){
  document.addEventListener('touchstart',e=>{if(window.scrollY<=0)pullStartY=e.touches[0].clientY;},{passive:true});
  document.addEventListener('touchmove',e=>{
    if(pullStartY&&e.touches[0].clientY-pullStartY>60&&window.scrollY<=0&&!pulling){
      pulling=true;toast('刷新中...');
      refreshAll().then(()=>{pulling=false;toast('已更新');});
    }
  },{passive:true});
  document.addEventListener('touchend',()=>{pullStartY=0;},{passive:true});
}

// ===== MARKET PAGE =====
// Fix #2: updated indices - 恒生科技 + 创业板指
const INDICES=['sh000001','sz399001','sz399006','hkHSTECH'];
const INDEX_NAMES={'sh000001':'上证指数','sz399001':'深证成指','sz399006':'创业板指','hkHSTECH':'恒生科技'};

async function refreshMarket(){
  try{var allCodes=INDICES.concat(DB.watchlist||[]);var data=await fetchQuote(allCodes);Object.assign(liveData,data);renderMarketPage();}catch(e){}
}

function renderMarketPage(){
  var el=document.getElementById('page-market'),cards='';
  INDICES.forEach(code=>{
    var d=liveData[code];if(!d)return;
    var cls=d.changePct>0?'up':d.changePct<0?'down':'flat',sign=d.changePct>0?'+':'';
    cards+='<div class="index-card" onclick="openChartModal(\''+code+'\')"><div class="index-name">'+(INDEX_NAMES[code]||d.name)+'</div><div class="index-price '+cls+'">'+fmt(d.price)+'</div><div class="index-change '+cls+'">'+sign+fmt(d.change)+' '+sign+d.changePct.toFixed(2)+'%</div></div>';
  });
  var wRows='';
  (DB.watchlist||[]).forEach(code=>{
    var d=liveData[code];if(!d)return;
    var cls=d.changePct>0?'up':d.changePct<0?'down':'flat',sign=d.changePct>0?'+':'';
    var mkt=code.startsWith('sh')?'SH':code.startsWith('sz')?'SZ':'HK';
    var bc=code.startsWith('sh')?'mkt-sh':code.startsWith('sz')?'mkt-sz':'mkt-hk';
    wRows+='<div class="list-row" onclick="openChartModal(\''+code+'\')"><div class="list-row-left"><div class="list-title">'+d.name+'<span class="mkt-badge '+bc+'">'+mkt+'</span></div><div class="list-subtitle">'+code+'</div></div><div class="list-row-right"><div class="list-value '+cls+'">'+fmt(d.price)+'</div><div class="list-detail '+cls+'">'+sign+d.changePct.toFixed(2)+'%</div></div></div>';
  });
  // Fix #1: preserve search input value across re-renders
  var searchVal=lastSearchValue;
  var searchResultsHtml=document.getElementById('search-results')?document.getElementById('search-results').innerHTML:'';
  el.innerHTML='<div class="section-header">大盘指数<span style="font-size:11px;color:var(--text3)">'+new Date().toLocaleTimeString()+'</span></div><div class="index-grid">'+cards+'</div><div class="section-header">股票查询</div><div class="search-bar"><svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg><input type="text" id="search-input" placeholder="输入股票代码 如 600519" value="'+searchVal+'" oninput="onSearchInput(this.value)"><span id="search-clear" style="display:'+(searchVal?'block':'none')+';color:var(--text3);font-size:18px;padding:0 4px;cursor:pointer" onclick="clearSearch()">✕</span></div><div id="search-results">'+searchResultsHtml+'</div>'+(wRows?'<div class="section-header">自选股<span style="font-size:11px;color:var(--text3)">'+DB.watchlist.length+'只</span></div><div class="ios-card">'+wRows+'</div>':'');
}

// ===== SEARCH =====
let searchTimeout=null;
function onSearchInput(val){
  lastSearchValue=val; // persist
  clearTimeout(searchTimeout);var el=document.getElementById('search-results');
  var clrBtn=document.getElementById('search-clear');
  if(clrBtn)clrBtn.style.display=val.trim()?'block':'none';
  if(!val.trim()){el.innerHTML='';return;}
  searchTimeout=setTimeout(async()=>{
    var code=normalizeCode(val),data=await fetchQuote([code]);
    if(data[code]){
      var d=data[code];liveData[code]=d;
      var cls=d.changePct>0?'up':d.changePct<0?'down':'flat',sign=d.changePct>0?'+':'';
      var mkt=code.startsWith('sh')?'SH':code.startsWith('sz')?'SZ':'HK';
      var bc=code.startsWith('sh')?'mkt-sh':code.startsWith('sz')?'mkt-sz':'mkt-hk';
      var inWatch=(DB.watchlist||[]).indexOf(code)>=0;
      el.innerHTML='<div class="ios-card"><div class="list-row"><div class="list-row-left" onclick="openTradeModal(\''+code+'\')"><div class="list-title">'+d.name+'<span class="mkt-badge '+bc+'">'+mkt+'</span></div><div class="list-subtitle">'+code+'</div></div><div class="list-row-right" style="display:flex;align-items:center;gap:10px"><div onclick="openTradeModal(\''+code+'\')" style="text-align:right"><div class="list-value '+cls+'">'+fmt(d.price)+'</div><div class="list-detail '+cls+'">'+sign+d.changePct.toFixed(2)+'%</div></div>'+(inWatch?'<button class="btn-sm btn-secondary" onclick="removeWatch(\''+code+'\')">已添加</button>':'<button class="btn-add-watch" onclick="addWatch(\''+code+'\',\''+d.name+'\')">+自选</button>')+'</div></div></div>';
    } else {
      el.innerHTML='<div style="padding:16px;color:var(--text2);font-size:14px;text-align:center">未找到该股票</div>';
    }
  },400);
}
function clearSearch(){lastSearchValue='';var inp=document.getElementById('search-input');if(inp)inp.value='';var el=document.getElementById('search-results');if(el)el.innerHTML='';var clr=document.getElementById('search-clear');if(clr)clr.style.display='none';}
function addWatch(code,name){if(!DB.watchlist)DB.watchlist=[];if(DB.watchlist.indexOf(code)<0){DB.watchlist.push(code);save();toast(name+' 已添加自选');renderMarketPage();}}
function removeWatch(code){DB.watchlist=(DB.watchlist||[]).filter(c=>c!==code);save();toast('已移除自选');renderMarketPage();}

// ===== HOLDINGS =====
async function refreshHoldings(){var codes=Object.keys(DB.holdings);if(!codes.length)return;var data=await fetchQuote(codes);Object.assign(liveData,data);}

function renderHoldings(){
  var el=document.getElementById('page-holdings'),codes=Object.keys(DB.holdings);
  if(!codes.length){lastPieData=null;el.innerHTML='<div class="spacer"></div><div class="empty-state"><div class="empty-icon">💼</div><div class="empty-text">暂无持仓<br>点击右上角 + 添加</div></div>';return;}
  var totalValue=0,totalCost=0,rows='',pieData=[];
  codes.forEach(code=>{
    var h=DB.holdings[code],live=liveData[code],price=live?live.price:0;
    var mv=price*h.totalQty,pnl=mv-h.totalCost,pnlPct=h.totalCost>0?(pnl/h.totalCost*100):0;
    var avg=h.totalQty>0?(h.totalCost/h.totalQty):0;
    var cls=pnl>0?'up':pnl<0?'down':'flat';
    var lc=live?(live.changePct>0?'up':live.changePct<0?'down':'flat'):'flat';
    var ls=live&&live.changePct>0?'+':'';
    var ps=pnlPct>0?'+':'';
    totalValue+=mv;totalCost+=h.totalCost;pieData.push({name:h.name,value:mv});
    rows+='<div class="list-row" onclick="openChartModal(\''+code+'\')"><div class="list-row-left"><div class="list-title">'+h.name+' <span class="'+lc+'" style="font-size:11px;font-weight:400">'+(live?ls+live.changePct.toFixed(2)+'%':'')+'</span></div><div class="list-subtitle">'+code+' · '+h.totalQty+'股 · 成本'+fmt(avg)+'</div></div><div class="list-row-right"><div class="list-value '+cls+'">'+(live?fmt(live.price):'--')+'</div><div class="list-detail '+cls+'">'+(pnl>0?'+':'')+fmt(pnl)+' <span style="font-size:11px">'+ps+pnlPct.toFixed(2)+'%</span></div></div></div>';
  });
  var tp=totalValue-totalCost,tpPct=totalCost>0?(tp/totalCost*100):0;
  var tc=tp>0?'up':tp<0?'down':'flat',ts=tp>0?'+':'';
  var logHtml='';
  if(DB.logs.length){
    var lr='';DB.logs.slice(0,20).forEach(log=>{var ib=log.action==='buy';lr+='<div class="log-item"><div class="log-top"><span class="log-badge '+(ib?'log-buy':'log-sell')+'">'+(ib?'买入':'卖出')+'</span><strong>'+log.name+'</strong><span class="log-time">'+log.time+'</span></div><div class="log-detail">'+log.code+' · '+log.qty+'股 × ¥'+fmt(log.price)+'</div></div>';});
    logHtml='<div class="section-header">操作记录<span style="font-size:11px;color:var(--accent);cursor:pointer" onclick="clearLogs()">清空</span></div><div class="ios-card">'+lr+'</div>';
  }
  // Check if pie data actually changed (avoid redrawing canvas)
  var pieChanged=!lastPieData||lastPieData.length!==pieData.length||pieData.some(function(d,i){return Math.abs(d.value-(lastPieData[i]?lastPieData[i].value:0))>0.01;});
  // Update summary + list without touching pie if it exists and hasn't changed
  var summaryHtml='<div class="spacer"></div><div class="summary-banner"><div class="summary-main"><div class="label">总市值</div><div class="value">¥'+totalValue.toFixed(2)+'</div></div><div class="summary-row"><div class="summary-col"><div class="label">总盈亏</div><div class="value '+tc+'">'+ts+tp.toFixed(2)+'</div></div><div class="summary-col"><div class="label">收益率</div><div class="value '+tc+'">'+ts+tpPct.toFixed(2)+'%</div></div><div class="summary-col"><div class="label">总成本</div><div class="value">¥'+totalCost.toFixed(2)+'</div></div></div></div>';
  var existingPie=document.getElementById('holdings-pie-section');
  if(!pieChanged&&existingPie){
    // Only update summary, list, and logs — leave pie DOM untouched
    var sumEl=document.getElementById('holdings-summary');if(sumEl)sumEl.innerHTML=summaryHtml;
    var listEl=document.getElementById('holdings-list');if(listEl)listEl.innerHTML=rows;
    var logEl=document.getElementById('holdings-logs');if(logEl)logEl.innerHTML=logHtml;
  } else {
    // Full rebuild (first render or pie data changed)
    el.innerHTML='<div id="holdings-summary">'+summaryHtml+'</div><div class="ios-card" id="holdings-pie-section"><div class="pie-wrap"><canvas class="pie-canvas" id="pie-chart" width="120" height="120"></canvas><div class="pie-legend" id="pie-legend"></div></div></div><div class="ios-card" id="holdings-list">'+rows+'</div><div id="holdings-logs">'+logHtml+'</div>';
    lastPieData=pieData;lastPieTotal=totalValue;
    setTimeout(function(){drawPieChart(pieData,totalValue);},50);
  }
}
function clearLogs(){if(confirm('确定清空？')){DB.logs=[];save();renderHoldings();toast('已清空');}}

// ===== PIE =====
const PIE_COLORS=['#ff453a','#30d158','#0a84ff','#ff9f0a','#bf5af2','#64d2ff','#ff375f','#ffd60a'];
function drawPieChart(data,total){
  var canvas=document.getElementById('pie-chart');if(!canvas||total<=0)return;
  var ctx=canvas.getContext('2d'),dpr=window.devicePixelRatio||1;
  canvas.width=120*dpr;canvas.height=120*dpr;ctx.scale(dpr,dpr);
  var cx=60,cy=60,r=50,start=-Math.PI/2;
  data.forEach(function(d,i){var pct=d.value/total,angle=pct*Math.PI*2;ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,start,start+angle);ctx.closePath();ctx.fillStyle=PIE_COLORS[i%PIE_COLORS.length];ctx.fill();start+=angle;});
  ctx.beginPath();ctx.arc(cx,cy,28,0,Math.PI*2);ctx.fillStyle=document.body.getAttribute('data-theme')!=='light'?'#1c1c1e':'#fff';ctx.fill();
  var leg=document.getElementById('pie-legend');if(!leg)return;
  leg.innerHTML=data.map(function(d,i){return '<div><span class="pie-dot" style="background:'+PIE_COLORS[i%PIE_COLORS.length]+'"></span>'+d.name+' '+(total>0?(d.value/total*100).toFixed(1):'0')+'%</div>';}).join('');
}

// ===== ADD / TRADE MODAL =====
function showAddModal(){openTradeModal('');}

function openTradeModal(code){
  var root=document.getElementById('modal-root');
  root.innerHTML=
    '<div class="sheet-overlay show" id="trade-sheet" onclick="if(event.target===this)closeTradeModal()"><div class="sheet"><div class="sheet-handle"></div>'+
    '<div class="sheet-header"><div class="sheet-title" id="trade-title">交易</div><button class="sheet-close" onclick="closeTradeModal()">完成</button></div>'+
    '<div class="sheet-body">'+
    '<div id="trade-stock-info" style="text-align:center;padding:4px 0"></div>'+
    '<div class="form-group"><label class="form-label">股票代码</label><input class="form-input" type="text" id="trade-code" placeholder="如 600519" oninput="onTradeCodeInput(this.value)"></div>'+
    '<div class="form-group"><label class="form-label">价格</label><input class="form-input" type="number" id="trade-price" step="0.001" inputmode="decimal" placeholder="价格"></div>'+
    '<div class="form-group"><label class="form-label">数量（股）</label><input class="form-input" type="number" id="trade-qty" step="100" inputmode="numeric" placeholder="数量"></div>'+
    '<input type="hidden" id="trade-name">'+
    '<div class="trade-row"><button class="btn-ios btn-buy" onclick="executeTrade(\'buy\')">买入</button><button class="btn-ios btn-sell" onclick="executeTrade(\'sell\')">卖出</button></div>'+
    '</div></div></div>';
  if(code){document.getElementById('trade-code').value=code;onTradeCodeInput(code);}
}

function closeTradeModal(){var s=document.getElementById('trade-sheet');if(s)s.remove();}

async function onTradeCodeInput(val){
  if(!val.trim())return;
  var code=normalizeCode(val);document.getElementById('trade-code').value=code;
  var data=await fetchQuote([code]);
  if(data[code]){
    var d=data[code];liveData[code]=d;
    document.getElementById('trade-name').value=d.name;
    document.getElementById('trade-price').value=fmt(d.price);
    var cls=d.changePct>0?'up':d.changePct<0?'down':'flat',sign=d.changePct>0?'+':'';
    document.getElementById('trade-stock-info').innerHTML='<div style="font-size:14px;color:var(--text2);margin-bottom:4px">'+d.name+'</div><span class="'+cls+'" style="font-size:26px;font-weight:700">'+fmt(d.price)+'</span> <span class="'+cls+'" style="font-size:13px">'+sign+fmt(d.change)+' '+sign+d.changePct.toFixed(2)+'%</span>';
    document.getElementById('trade-title').textContent=d.name;
  }
}

function executeTrade(action){
  var code=(document.getElementById('trade-code').value||'').trim();
  var name=(document.getElementById('trade-name').value||'').trim();
  var price=parseFloat(document.getElementById('trade-price').value);
  var qty=parseInt(document.getElementById('trade-qty').value);
  if(!code||!name||!price||!qty||qty<=0){toast('请填写完整信息');return;}
  if(action==='sell'){var h=DB.holdings[code];if(!h||h.totalQty<qty){toast('持仓不足');return;}var avg=h.totalCost/h.totalQty;h.totalQty-=qty;h.totalCost-=avg*qty;if(h.totalQty<=0)delete DB.holdings[code];}
  else{if(!DB.holdings[code])DB.holdings[code]={code:code,name:name,totalQty:0,totalCost:0};DB.holdings[code].totalQty+=qty;DB.holdings[code].totalCost+=price*qty;DB.holdings[code].name=name;}
  DB.logs.unshift({time:new Date().toLocaleString(),action:action,code:code,name:name,price:price,qty:qty,timestamp:Date.now()});
  save();toast(action==='buy'?'买入成功':'卖出成功');closeTradeModal();refreshHoldings().then(()=>renderHoldings());
}

// ===== CHART MODAL =====
function openChartModal(code){
  currentChartCode=code;
  var h=DB.holdings[code],live=liveData[code],name=h?h.name:(live?live.name:code);
  var info='';
  if(live){
    var cls=live.changePct>0?'up':live.changePct<0?'down':'flat',sign=live.changePct>0?'+':'';
    info='<div style="text-align:center;padding:6px 0"><span class="'+cls+'" style="font-size:26px;font-weight:700">'+fmt(live.price)+'</span><br><span class="'+cls+'" style="font-size:13px">'+sign+fmt(live.change)+' '+sign+live.changePct.toFixed(2)+'%</span>';
    if(h&&h.totalQty>0)info+='<br><span style="color:var(--text2);font-size:12px">'+h.totalQty+'股 · 成本'+fmt(h.totalCost/h.totalQty)+'</span>';
    info+='</div>';
  }
  var root=document.getElementById('modal-root');
  root.innerHTML='<div class="sheet-overlay show" id="chart-sheet" onclick="if(event.target===this)closeChartModal()"><div class="sheet"><div class="sheet-handle"></div><div class="sheet-header"><div class="sheet-title">'+name+'</div><button class="sheet-close" onclick="closeChartModal()">完成</button></div><div class="sheet-body">'+info+'<div class="chart-wrap" style="height:240px"><canvas id="kline-chart"></canvas></div><div class="chart-period"><button class="period-btn active" onclick="selectPeriod(this,\'day\')">日K</button><button class="period-btn" onclick="selectPeriod(this,\'week\')">周K</button><button class="period-btn" onclick="selectPeriod(this,\'month\')">月K</button></div><div class="trade-row"><button class="btn-ios btn-buy" onclick="tradeFromChart(\'buy\')">买入</button><button class="btn-ios btn-sell" onclick="tradeFromChart(\'sell\')">卖出</button></div></div></div></div>';
  loadKline('day');
}

function closeChartModal(){var s=document.getElementById('chart-sheet');if(s)s.remove();}
function selectPeriod(btn,p){document.querySelectorAll('.period-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');loadKline(p);}
function tradeFromChart(a){var c=currentChartCode;closeChartModal();openTradeModal(c);if(a==='sell')setTimeout(()=>{var h=DB.holdings[c];if(h)document.getElementById('trade-qty').value=h.totalQty;},100);}
function loadKline(p){drawKlineChart(currentChartCode,p);}

async function drawKlineChart(code,period){
  var canvas=document.getElementById('kline-chart');if(!canvas)return;
  var ctx=canvas.getContext('2d'),dpr=window.devicePixelRatio||1;
  canvas.width=canvas.offsetWidth*dpr;canvas.height=canvas.offsetHeight*dpr;ctx.scale(dpr,dpr);
  var W=canvas.offsetWidth,H=canvas.offsetHeight;ctx.clearRect(0,0,W,H);
  var num=period==='day'?60:period==='week'?40:24;
  var kdata=await fetchKlineData(code,period,num);
  if(!kdata||!kdata.length){ctx.fillStyle=getComputedStyle(document.body).getPropertyValue('--text3');ctx.font='14px -apple-system,sans-serif';ctx.textAlign='center';ctx.fillText('暂无K线数据',W/2,H/2);return;}
  drawCandles(ctx,kdata,W,H);
}

function drawCandles(ctx,data,W,H){
  var isDark=document.body.getAttribute('data-theme')!=='light';
  var gridC=isDark?'rgba(255,255,255,.06)':'rgba(0,0,0,.06)';
  var labelC=isDark?'rgba(255,255,255,.3)':'rgba(0,0,0,.3)';
  var upC=getComputedStyle(document.body).getPropertyValue('--red').trim();
  var dnC=getComputedStyle(document.body).getPropertyValue('--green').trim();
  var pad={top:8,bottom:22,left:4,right:48},cW=W-pad.left-pad.right,cH=H-pad.top-pad.bottom;
  var minP=Infinity,maxP=-Infinity;
  data.forEach(d=>{minP=Math.min(minP,d.low);maxP=Math.max(maxP,d.high);});
  var r=maxP-minP||1;minP-=r*.05;maxP+=r*.05;var pR=maxP-minP;
  var barW=cW/data.length,candleW=Math.max(barW*.65,2);
  ctx.strokeStyle=gridC;ctx.lineWidth=.5;
  for(var i=0;i<=4;i++){var y=pad.top+(cH/4)*i;ctx.beginPath();ctx.moveTo(pad.left,y);ctx.lineTo(W-pad.right,y);ctx.stroke();ctx.fillStyle=labelC;ctx.font='10px -apple-system,sans-serif';ctx.textAlign='left';ctx.fillText((maxP-(pR/4)*i).toFixed(P),W-pad.right+4,y+4);}
  data.forEach((d,i)=>{
    var x=pad.left+barW*i+barW/2,isUp=d.close>=d.open,color=isUp?upC:dnC;
    var oY=pad.top+(1-(d.open-minP)/pR)*cH,cY=pad.top+(1-(d.close-minP)/pR)*cH;
    var hY=pad.top+(1-(d.high-minP)/pR)*cH,lY=pad.top+(1-(d.low-minP)/pR)*cH;
    ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,hY);ctx.lineTo(x,lY);ctx.stroke();
    ctx.fillStyle=color;ctx.fillRect(x-candleW/2,Math.min(oY,cY),candleW,Math.max(Math.abs(cY-oY),1));
    if(i%Math.ceil(data.length/5)===0){ctx.fillStyle=labelC;ctx.font='9px -apple-system,sans-serif';ctx.textAlign='center';ctx.fillText(d.date.slice(5),x,H-4);}
  });
}

// ===== SETTINGS =====
function renderSettingsPage(){
  var el=document.getElementById('page-settings'),loggedIn=!!currentUser,theme=DB.settings.theme||'dark';
  var syncHtml;
  if(!firebaseReady){
    syncHtml='<div class="sync-card"><div class="sync-avatar">☁️</div><div style="font-size:15px;font-weight:600;margin-bottom:6px">云同步</div><div style="font-size:12px;color:var(--text2);line-height:1.7;text-align:left;margin-bottom:12px">如需跨设备同步，请配置 Firebase：<br>① console.firebase.google.com 新建项目<br>② 启用 Authentication（Google 登录）<br>③ 启用 Realtime Database（测试模式）<br>④ 项目设置 → 添加 Web 应用 → 复制配置<br>⑤ 填入 app.js 顶部 firebaseConfig</div><div style="font-size:11px;color:var(--text3)">当前可用导出/导入备份</div></div>';
  } else if(loggedIn){
    var u=currentUser;
    syncHtml='<div class="sync-card"><div class="sync-avatar">'+(u.photoURL?'<img src="'+u.photoURL+'">':'👤')+'</div><div class="sync-name">'+(u.displayName||'用户')+'</div><div class="sync-email">'+(u.email||'')+'</div><div style="margin-top:10px;display:flex;gap:8px;justify-content:center"><button class="btn-ios btn-secondary btn-sm" onclick="syncFromCloud()">↓ 同步</button><button class="btn-ios btn-secondary btn-sm" onclick="googleSignOut()">退出</button></div></div>';
  } else {
    syncHtml='<div class="sync-card"><div class="sync-avatar">☁️</div><div style="font-size:13px;color:var(--text2);margin-bottom:10px">登录 Google 同步数据</div><button class="btn-ios btn-accent" style="max-width:240px;margin:0 auto" onclick="googleSignIn()">登录 Google</button></div>';
  }
  el.innerHTML='<div class="spacer"></div>'+syncHtml+
    '<div class="section-header">AI 智能推荐</div><div class="ios-card"><div class="settings-row"><span class="settings-label">API Key</span><input class="form-input" style="width:55%;font-size:13px" type="password" placeholder="DeepSeek API Key" value="'+(DB.settings.aiApiKey||'')+'" onchange="saveAiKey(this.value)"></div><div class="settings-row"><span class="settings-label">模型</span><select class="form-input" style="width:55%;font-size:13px" onchange="saveAiModel(this.value)"><option value="deepseek-chat"'+(DB.settings.aiModel==='deepseek-chat'?' selected':'')+'>DeepSeek Chat</option><option value="deepseek-reasoner"'+(DB.settings.aiModel==='deepseek-reasoner'?' selected':'')+'>DeepSeek R1</option></select></div><div style="padding:10px 16px;font-size:11px;color:var(--text2);line-height:1.6">在 <a href="https://platform.deepseek.com" target="_blank" style="color:var(--accent)">platform.deepseek.com</a> 注册获取 API Key（新用户有免费额度）</div></div>'+
    '<div class="section-header">偏好设置</div><div class="ios-card"><div class="settings-row"><span class="settings-label">外观</span><button class="btn-ios btn-secondary btn-sm" onclick="toggleTheme()">'+(theme==='dark'?'🌙 深色':'☀️ 浅色')+'</button></div><div class="settings-row"><span class="settings-label">刷新间隔</span><div style="display:flex;align-items:center;gap:4px"><input class="settings-input" type="number" id="refresh-interval" value="'+(DB.settings.refreshInterval||10)+'" min="5" max="60" onchange="setRefreshInterval(this.value)"><span style="color:var(--text2);font-size:13px">秒</span></div></div></div>'+
    '<div class="section-header">数据</div><div class="ios-card"><div class="settings-row" onclick="manualExport()" style="cursor:pointer"><span class="settings-label">📤 导出</span><span style="color:var(--text3)">›</span></div><div class="settings-row" onclick="manualImport()" style="cursor:pointer"><span class="settings-label">📥 文件导入</span><span style="color:var(--text3)">›</span></div><div class="settings-row" onclick="pasteImport()" style="cursor:pointer"><span class="settings-label">📋 粘贴导入</span><span style="color:var(--text3)">›</span></div></div>'+
    '<div style="text-align:center;padding:16px;font-size:11px;color:var(--text3)">股票助手 v1.1 · 数据来源：腾讯财经<br>仅供参考，不构成投资建议</div>';
}
function saveAiKey(v){DB.settings.aiApiKey=v.trim();save();toast('已保存');}
function saveAiModel(v){DB.settings.aiModel=v;save();}

// ===== FIREBASE SYNC =====
function googleSignIn(){if(!firebaseReady){toast('请先配置 Firebase');return;}var p=new firebase.auth.GoogleAuthProvider();firebaseAuth.signInWithPopup(p).then(()=>{toast('登录成功');syncToCloud();}).catch(()=>{toast('登录失败');});}
function googleSignOut(){if(!firebaseReady)return;firebaseAuth.signOut().then(()=>{currentUser=null;toast('已退出');renderSettingsPage();});}
function syncToCloud(){if(!currentUser||!firebaseReady)return;firebaseDB.ref('users/'+currentUser.uid+'/data').set(DB).catch(()=>{});}
function syncFromCloud(){if(!currentUser||!firebaseReady)return;firebaseDB.ref('users/'+currentUser.uid+'/data').once('value').then(s=>{var d=s.val();if(d&&d.holdings){DB=d;if(!DB.settings)DB.settings={refreshInterval:10,theme:'dark'};if(!DB.watchlist)DB.watchlist=[];localStorage.setItem('stock_db',JSON.stringify(DB));applyTheme(DB.settings.theme);toast('已同步');refreshAll();}else toast('云端暂无数据');}).catch(()=>toast('同步失败'));}

// ===== EXPORT / IMPORT =====
function manualExport(){var d=JSON.stringify(DB,null,2),b=new Blob([d],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='stock_'+new Date().toISOString().slice(0,10)+'.json';a.click();URL.revokeObjectURL(u);toast('已导出');}
function manualImport(){
  var root=document.getElementById('modal-root');
  root.innerHTML='<div class="sheet-overlay show" id="import-sheet" onclick="if(event.target===this)this.remove()"><div class="sheet"><div class="sheet-handle"></div><div class="sheet-header"><div class="sheet-title">导入数据</div><button class="sheet-close" onclick="document.getElementById(\'import-sheet\').remove()">关闭</button></div><div class="sheet-body"><div style="text-align:center;padding:16px 0"><input type="file" id="import-file-input" accept=".json,application/json" style="display:none" onchange="handleFileImport(this)"><button class="btn-ios btn-accent" onclick="document.getElementById(\'import-file-input\').click()" style="margin-bottom:12px">选择 JSON 文件</button><div style="font-size:12px;color:var(--text2);margin-top:8px">如果文件选择器无法打开，请使用粘贴导入</div></div></div></div></div>';
}
function handleFileImport(input){
  var f=input.files&&input.files[0];if(!f)return;
  var r=new FileReader();r.onload=function(ev){applyImportData(ev.target.result);};r.readAsText(f);
}
function pasteImport(){
  var root=document.getElementById('modal-root');
  root.innerHTML='<div class="sheet-overlay show" id="paste-sheet" onclick="if(event.target===this)this.remove()"><div class="sheet"><div class="sheet-handle"></div><div class="sheet-header"><div class="sheet-title">粘贴导入</div><button class="sheet-close" onclick="document.getElementById(\'paste-sheet\').remove()">关闭</button></div><div class="sheet-body"><div style="font-size:13px;color:var(--text2);margin-bottom:8px">将导出的 JSON 数据粘贴到下方：</div><textarea id="paste-area" class="form-input" style="height:160px;font-size:13px;font-family:monospace;resize:none" placeholder="粘贴 JSON 数据..."></textarea><button class="btn-ios btn-accent" style="margin-top:12px" onclick="applyImportData(document.getElementById(\'paste-area\').value)">确认导入</button></div></div></div>';
}
function applyImportData(text){
  try{var d=JSON.parse(text);if(d.holdings){DB=d;if(!DB.watchlist)DB.watchlist=[];if(!DB.settings)DB.settings={refreshInterval:10,theme:'dark'};save();toast('导入成功');document.getElementById('modal-root').innerHTML='';refreshAll();}else{toast('无效数据：缺少 holdings');}}catch(e){toast('解析失败，请检查 JSON 格式');}
}

// ===== REFRESH =====
function setRefreshInterval(v){DB.settings.refreshInterval=parseInt(v)||10;save();startAutoRefresh();}
function startAutoRefresh(){if(refreshTimer)clearInterval(refreshTimer);refreshTimer=setInterval(refreshAll,(DB.settings.refreshInterval||10)*1000);}
async function refreshAll(){
  await refreshMarket();
  await refreshHoldings();
  if(document.getElementById('page-holdings').classList.contains('active'))renderHoldings();
}

// ===== AI RECOMMENDATION =====
let aiLoading=false;
function openAiModal(){
  if(!DB.settings.aiApiKey){toast('请先在设置中配置 AI API Key');return;}
  var root=document.getElementById('modal-root');
  root.innerHTML='<div class="sheet-overlay show" id="ai-sheet" onclick="if(event.target===this)closeAiModal()"><div class="sheet"><div class="sheet-handle"></div><div class="sheet-header"><div class="sheet-title">🤖 AI 智能推荐</div><button class="sheet-close" onclick="closeAiModal()">关闭</button></div><div class="sheet-body"><div id="ai-content" style="padding:8px 0"><div style="text-align:center;padding:30px;color:var(--text2)"><div style="font-size:28px;margin-bottom:10px">🔄</div>正在分析持仓与行情数据...</div></div></div></div></div>';
  requestAiAdvice();
}
function closeAiModal(){var s=document.getElementById('ai-sheet');if(s)s.remove();}

async function requestAiAdvice(){
  if(aiLoading)return;aiLoading=true;
  // Build context from holdings + market data
  var holdingsInfo=[];
  Object.keys(DB.holdings).forEach(code=>{
    var h=DB.holdings[code],live=liveData[code];
    if(!h||!h.totalQty)return;
    var price=live?live.price:0,avg=h.totalQty>0?(h.totalCost/h.totalQty):0;
    var pnl=price*h.totalQty-h.totalCost,pnlPct=h.totalCost>0?(pnl/h.totalCost*100):0;
    holdingsInfo.push(h.name+'('+code+') '+h.totalQty+'股, 成本价'+avg.toFixed(3)+', 现价'+price.toFixed(3)+', 盈亏'+pnl.toFixed(2)+'('+pnlPct.toFixed(2)+'%)'+(live?', 今日涨幅'+live.changePct.toFixed(2)+'%':''));
  });
  var indexInfo=[];
  INDICES.forEach(code=>{var d=liveData[code];if(d)indexInfo.push((INDEX_NAMES[code]||d.name)+' '+d.price.toFixed(2)+' '+d.changePct.toFixed(2)+'%');});
  var prompt='你是一位专业的量化金融分析师。请根据以下实时数据给出投资建议。\n\n';
  prompt+='【大盘行情】\n'+indexInfo.join('\n')+'\n\n';
  if(holdingsInfo.length){prompt+='【当前持仓】\n'+holdingsInfo.join('\n')+'\n\n';}else{prompt+='【当前持仓】无\n\n';}
  prompt+='请给出：\n1. 大盘趋势简评（2-3句）\n2. 持仓操作建议（每只股票：持有/加仓/减仓/清仓，附理由）\n3. 推荐1-2只潜力股（附风险提示）\n\n请保持专业冷静，用中文回答，格式清晰。';

  try{
    var resp=await fetch('https://api.deepseek.com/chat/completions',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+DB.settings.aiApiKey},
      body:JSON.stringify({model:DB.settings.aiModel||'deepseek-chat',messages:[{role:'system',content:'你是一位顶级量化金融分析师和资深股票操盘手，擅长A股和港股分析。回答简洁专业，使用中文。'},{role:'user',content:prompt}],max_tokens:1500,temperature:0.7})
    });
    if(!resp.ok){var err=await resp.text();throw new Error(err);}
    var json=await resp.json();
    var text=json.choices&&json.choices[0]&&json.choices[0].message?json.choices[0].message.content:'无法获取建议';
    var html=text.replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>');
    var el=document.getElementById('ai-content');
    if(el)el.innerHTML='<div style="font-size:14px;line-height:1.8;color:var(--text);padding:4px 0">'+html+'</div><div style="text-align:center;margin-top:16px"><button class="btn-ios btn-secondary btn-sm" onclick="requestAiAdvice()">🔄 重新分析</button></div><div style="font-size:11px;color:var(--text3);text-align:center;margin-top:10px">AI 建议仅供参考，不构成投资建议</div>';
  }catch(e){
    var el=document.getElementById('ai-content');
    if(el)el.innerHTML='<div style="text-align:center;padding:20px;color:var(--red)"><div style="font-size:14px;margin-bottom:8px">分析失败</div><div style="font-size:12px;color:var(--text2)">'+e.message+'</div><div style="margin-top:12px"><button class="btn-ios btn-secondary btn-sm" onclick="requestAiAdvice()">重试</button></div></div>';
  }
  aiLoading=false;
}

// ===== INIT =====
applyTheme(DB.settings.theme||'dark');
initFirebase();
initPullRefresh();
refreshAll();
startAutoRefresh();
renderMarketPage();
