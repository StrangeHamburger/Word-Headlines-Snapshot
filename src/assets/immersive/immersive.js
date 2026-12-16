(function(){
'use strict';
var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var body=document.body;
var articles=$$('.country'),choices=$$('.country-choice');
var storyPanel=$('.story-panel'),countryIndex=$('.country-index'),labelLayer=$('#globe-labels');
var hoverLabel=$('#hover-label'),eventSummary=$('#event-summary'),locationReadout=$('#location-readout');
var worldViewButton=$('#world-view'),hint=$('#gesture-hint'),globeToggle=$('#globe-toggle');
var summaryDrawer=$('#story-dialog');
var playButton=$('#play-snapshot'),playbackBar=$('#playback'),playbackTitle=$('#playback-title'),playbackKicker=$('#playback-kicker'),playbackToggle=$('#playback-toggle'),playbackChapters=$('#playback-chapters');
var POINTS_DATA=(typeof POINTS!=='undefined'&&POINTS)?POINTS:[];
var EVENTS=(typeof EVENT_LINKS!=='undefined'&&EVENT_LINKS)?EVENT_LINKS:{};
var COUNTS=(typeof COUNTRY_COUNTS!=='undefined'&&COUNTRY_COUNTS)?COUNTRY_COUNTS:{};
var ARCS=(typeof COUNTRY_ARCS!=='undefined'&&COUNTRY_ARCS)?COUNTRY_ARCS:{arcs:[]};
var SNAPSHOT=(typeof SNAPSHOT_SLOT!=='undefined'&&SNAPSHOT_SLOT)?SNAPSHOT_SLOT:'';
var COUNTRY_TOTAL=(typeof VALID_COUNTRIES!=='undefined')?VALID_COUNTRIES:POINTS_DATA.length;
var REGIONS={US:['americas','#55A7FF'],CA:['americas','#55A7FF'],MX:['americas','#55A7FF'],BR:['americas','#55A7FF'],GB:['europe','#B69CFF'],DE:['europe','#B69CFF'],FR:['europe','#B69CFF'],IT:['europe','#B69CFF'],ES:['europe','#B69CFF'],RU:['europe','#B69CFF'],JP:['asia','#FFC35A'],KR:['asia','#FFC35A'],IN:['asia','#FFC35A'],ID:['asia','#FFC35A'],CN:['asia','#FFC35A'],AU:['oceania','#42D6C5'],ZA:['africa','#E8A754']};
var BY_CODE={};POINTS_DATA.forEach(function(p){BY_CODE[p.code]=p});
var hashCode=location.hash.replace('#','').toUpperCase();
var activeCode=null;
var activeEvent=null,pinnedEvent=null,selectionToken=0,hovered=null,cameraTween=null,lastPointer={x:0,y:0,moved:0};
var playback={active:false,paused:false,manual:false,index:0,events:[],stops:[],nextAt:0,remaining:9000,duration:9000};
var eventView=null,eventShotCache={};
var scene=null,camera=null,renderer=null,controls=null,loader=null,manager=null;
var scheduleUpgrade=null;
var earth=null,atmosphereGlow=null,galaxy=null,stars=null,starMat=null,borderLines=null,borderMat=null,arcGroup=null,rippleMap=null;
var arcMesh=null,arcMat=null,arcUniforms=null,arcState=null,arcGeoCache={};
var _v1=null,_v2=null,_v3=null,_v4=null;
var COL_WORLD=null,COL_HOVER=null,COL_RELATED=null;
/* P1 性能：自适应画质与帧步进（60fps 上限 / 帧耗时看门狗 / 摘要全遮时跳过绘制） */
var perf={cap:0,initCap:2,down:false,lock:false,strikes:0,frames:0,accum:0,coolUntil:0,pending:null};
var frameDue=0,FRAME_INTERVAL=1000/60;
var territoryGroup=null,territoryCode=null;
var ripples=[];
var sceneAvailable=false,sceneStarted=false,sceneFailed=false,hasGeo=true;
var ui={panel:null,nav:null,topbar:null,location:null,summary:null};
var labelLayerReady=false;
var lastInteraction=performance.now();
var lastNow=0,viewOffsetX=0,viewOffsetY=0,viewOffsetTargetX=0,viewOffsetTargetY=0,viewApplied=false;
var MOBILE_VIEW=window.innerWidth<=760;
var worldDistance=MOBILE_VIEW?6.9:3.4,countryDistance=MOBILE_VIEW?6.6:2.42;
var sunDirection=null;
/* 摘要侧栏 + 3D→平面（设计稿） */
var summaryState={open:false,progress:0,target:0,code:null,place:null,centerLon:0,centerLat:0,targetDir:null,pushedDist:2.05,focalX:0,focalY:0,pxPerDeg:16,mapKey:'',mapCode:'',landData:null,landTint:null,landDay:null,landNight:null,landLoading:false,landCbs:[],bakeMs:0,startDir:null,startDist:2.42,slerpQuat:null,covered:false};
var FOCUS_COLORS={US:'#55A7FF',CA:'#55A7FF',MX:'#55A7FF',BR:'#55A7FF',GB:'#B69CFF',DE:'#B69CFF',FR:'#B69CFF',IT:'#B69CFF',ES:'#B69CFF',RU:'#B69CFF',JP:'#FFC35A',KR:'#FFC35A',IN:'#FFC35A',ID:'#FFC35A',CN:'#FFC35A',AU:'#42D6C5',ZA:'#E8A754'};
var DESKTOP_FIT={US:.82,CA:.78,BR:.82,AU:.80,MX:.92,IN:.92,ID:.88,ZA:.94,GB:1.04,DE:1.04,FR:1.04,IT:1.06,ES:1.02,CN:.84,RU:.62,JP:1.04,KR:1.12};
var MOBILE_SPAN={US:60,CA:75,BR:48,MX:38,GB:22,DE:20,FR:26,IT:22,ES:26,CN:42,RU:120,JP:26,KR:14,IN:30,ID:46,AU:44,ZA:28};
var suppressHoverEvent=false;
var countryIntroEl=null;
var REGION_ZH={americas:'美洲',europe:'欧洲',asia:'亚洲',oceania:'大洋洲',africa:'非洲',others:'其他'};
var COUNTRY_INTRO={
  US:'联邦制国家，媒体以全国性大报、商业电视网与公共广播为主，联邦政治与司法议题常年占据头条。',
  BR:'南美洲人口最多的联邦共和国，媒体高度集中于圣保罗与里约，亚马孙环境与原住民议题备受关注。',
  CA:'北美议会制联邦国家，与美国共享漫长边境和紧密贸易联系，公共广播与全国性报纸影响广泛。',
  MX:'拉丁美洲重要经济体，与美国在贸易、移民和安全议题上高度交织，首都墨西哥城是全国舆论中心。',
  GB:'议会制君主立宪国家，伦敦是全球重要舆论中心，全国性报纸与公共广播构成主要新闻生态。',
  DE:'欧盟最大经济体，联邦制议会民主国家，公共广播与全国性严肃报纸并重，州级政治同样受关注。',
  FR:'半总统制共和国，外交与国内政治议题并重，巴黎集中了主要全国性媒体与舆论资源。',
  IT:'议会制共和国，地中海沿岸的欧盟创始成员国，全国性报纸与电视新闻共同塑造公共议程。',
  ES:'议会制君主国，与拉丁美洲保持紧密语言文化联系，马德里与巴塞罗那是两大舆论中心。',
  CN:'东亚国家，首都北京，官方媒体与市场化媒体并存，政治、经济与外交议题在头条中占比较高。',
  RU:'横跨欧亚的联邦制国家，首都莫斯科，安全、外交、能源与国内经济议题常居头条。',
  JP:'东亚议会制君主国，新闻业以全国性大报和通信社为核心，东京集中了主要媒体与政治机构。',
  KR:'东亚总统制共和国，媒体高度关注宪政、司法与朝野政治，首尔是全国新闻中心。',
  IN:'南亚人口最多的联邦议会制国家，英语媒体发达，新德里与孟买是全国舆论与商业中心。',
  ID:'东南亚最大群岛国家，全球穆斯林人口最多，雅加达是全国政治与媒体中心，地方议题多元。',
  AU:'南半球议会制联邦国家，气候、能源与亚太安全议题突出，悉尼与堪培拉是主要新闻中心。',
  ZA:'非洲最南端的宪政民主国家，金砖与 G20 重要成员，约翰内斯堡与比勒陀利亚是舆论与政治中心。'
};
var flatRoot=null,flatSharp=null,flatSoft=null,focusEl=null,summaryEdgeEl=null,summaryTrigger=null,summaryInited=false;

function latLon(lon,lat,r){var phi=(90-lat)*Math.PI/180,theta=(lon+180)*Math.PI/180;return new THREE.Vector3(-r*Math.sin(phi)*Math.cos(theta),r*Math.cos(phi),r*Math.sin(phi)*Math.sin(theta))}
function point(code){return BY_CODE[code]}
function smoothstep(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
function markInteraction(){lastInteraction=performance.now()}
function hideHint(){if(hint){hint.classList.add('is-hidden')}}
function clearHover(){
  hovered=null;if(hoverLabel)hoverLabel.classList.remove('is-visible');
  if(renderer&&renderer.domElement)renderer.domElement.style.cursor='grab';
  if(sceneAvailable)updateMarkers(performance.now());
}
function updateHoverLabel(hit){
  if(!hoverLabel)return;
  if(!hit){hoverLabel.classList.remove('is-visible');return}
  var accent=(REGIONS[hit.code]||[])[1]||'#8FC7FF';
  hoverLabel.style.setProperty('--hover-accent',accent);
  hoverLabel.textContent=hit.name+' · '+(COUNTS[hit.code]||0)+' 条头条';
  var w=hoverLabel.offsetWidth||150,h=hoverLabel.offsetHeight||28,x=0,y=0;
  if(camera&&hit.v&&_v4){
    _v4.copy(hit.v).project(camera);
    x=(_v4.x*.5+.5)*innerWidth+18;y=(-_v4.y*.5+.5)*innerHeight-14;
  }
  x=Math.max(8,Math.min(x,innerWidth-w-8));
  y=Math.max(8,Math.min(y,innerHeight-h-8));
  hoverLabel.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0)';
  hoverLabel.classList.add('is-visible');
}
function getRect(el){if(!el)return null;var r=el.getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}}
function rectsOverlap(a,b){if(!a||!b)return false;return a.left<b.right+6&&a.right>b.left-6&&a.top<b.bottom+6&&a.bottom>b.top-6}

function createLabels(){
  if(labelLayerReady||!labelLayer)return;
  labelLayerReady=true;
  POINTS_DATA.forEach(function(p){
    var el=document.createElement('span');el.className='globe-label';el.dataset.code=p.code;el.textContent=p.name;el.setAttribute('aria-hidden','true');labelLayer.appendChild(el);p.label=el;
  });
}
function updateViewTarget(){
  if(summaryActive()){var sf=summaryFocal();viewOffsetTargetX=Math.max(0,Math.round(window.innerWidth/2-sf.x));viewOffsetTargetY=Math.max(0,Math.round(window.innerHeight/2-sf.y));return;}
  if(!camera||body.classList.contains('is-globe-mode')||(playback.active&&window.innerWidth<=760)){viewOffsetTargetX=0;viewOffsetTargetY=0;return}
  var w=window.innerWidth,h=window.innerHeight;
  if(w<=760){
    if(!ui.panel){viewOffsetTargetX=0;viewOffsetTargetY=0;return}
    var top=ui.topbar?ui.topbar.bottom:0,desired=(top+ui.panel.top)/2;
    viewOffsetTargetX=0;viewOffsetTargetY=Math.max(0,h/2-desired);
    return;
  }
  var desiredX=ui.panel?Math.max(w*.3,ui.panel.left*.6):w*.5;
  viewOffsetTargetX=Math.max(0,Math.round(w/2-desiredX));viewOffsetTargetY=0;
}
function measureUi(){
  if(!storyPanel)return;
  ui.nav=getRect(countryIndex);
  if(countryIndex)document.documentElement.style.setProperty('--nav-h',countryIndex.offsetHeight+'px');
  ui.topbar=getRect($('.topbar'));
  ui.location=getRect(locationReadout);
  ui.summary=(eventSummary&&!eventSummary.hidden)?getRect(eventSummary):null;
  ui.panel=(body.classList.contains('is-globe-mode')||(playback.active&&window.innerWidth<=760))?null:getRect(storyPanel);
  POINTS_DATA.forEach(function(p){if(p.label){p.label._w=p.label.offsetWidth;p.label._h=p.label.offsetHeight}});
  updateViewTarget();
}
function hideLabel(el){if(!el)return;if(el._shown){el._shown=false;el.classList.remove('is-visible','is-active','is-related','is-hover')}el._want=false}
function showLabel(el){if(el&&!el._shown){el._shown=true;el.classList.add('is-visible')}}
function hitsSafeArea(r){
  if(ui.nav&&r.bottom>ui.nav.top-8)return true;
  if(ui.topbar&&r.top<ui.topbar.bottom+6)return true;
  if(ui.panel){if(window.innerWidth<=760){if(r.bottom>ui.panel.top-10)return true;}else if(r.right>ui.panel.left-12)return true;}
  if(ui.location&&rectsOverlap(r,ui.location))return true;
  if(ui.summary&&rectsOverlap(r,ui.summary))return true;
  return false;
}
function updateLabels(){
  if(!sceneAvailable||!labelLayer)return;
  if(summaryActive()){POINTS_DATA.forEach(function(p){if(p.label)hideLabel(p.label)});return}
  var mobile=window.innerWidth<=760,globeMode=body.classList.contains('is-globe-mode');
  if(mobile&&!globeMode&&!activeEvent){POINTS_DATA.forEach(function(p){if(p.label)hideLabel(p.label)});return}
  var relatedCodes=(activeEvent&&EVENTS[activeEvent]&&EVENTS[activeEvent].codes)?EVENTS[activeEvent].codes:[];
  var zoomed=camera.position.length()<2.65;
  var showAll=!mobile&&(zoomed||globeMode);
  var items=[];
  POINTS_DATA.forEach(function(p){
    if(!p.label||!p.marker){return}
    p.label._want=false;
    var isActive=p.code===activeCode,isRelated=relatedCodes.indexOf(p.code)!==-1,isHover=p===hovered;
    var show=front(p)&&(isActive||isRelated||isHover||showAll);
    if(isHover)show=false;
    if(!show)return;
    var v=_v3.copy(p.marker.position).project(camera);
    if(v.z<-1||v.z>1)return;
    var x=(v.x*.5+.5)*window.innerWidth,y=(-v.y*.5+.5)*window.innerHeight;
    var w=p.label._w||60,h=p.label._h||24;
    var rect={left:x-w/2,right:x+w/2,top:y-h*1.4,bottom:y-h*.4};
    if(rect.right<0||rect.left>window.innerWidth||rect.bottom<0||rect.top>window.innerHeight)return;
    items.push({p:p,x:x,y:y,rect:rect,priority:isActive?0:(isHover?1:(isRelated?2:3))});
  });
  items.sort(function(a,b){return a.priority-b.priority});
  var placed=[];
  items.forEach(function(item){
    if(hitsSafeArea(item.rect))return;
    for(var i=0;i<placed.length;i++){if(rectsOverlap(item.rect,placed[i]))return}
    placed.push(item.rect);
    var el=item.p.label;
    el._want=true;
    showLabel(el);
    el.classList.toggle('is-active',item.p.code===activeCode);
    el.classList.toggle('is-related',relatedCodes.indexOf(item.p.code)!==-1);
    el.classList.toggle('is-hover',false);
    var tf='translate3d('+item.x.toFixed(1)+'px,'+item.y.toFixed(1)+'px,0) translate(-50%,-140%)';
    if(el._tf!==tf){el._tf=tf;el.style.transform=tf}
  });
  POINTS_DATA.forEach(function(p){if(p.label&&!p.label._want)hideLabel(p.label)});
}

// 每帧调用的地方复用这几个临时向量，不再每次 clone
function front(p){_v1.copy(p.marker.position).normalize();_v2.copy(camera.position).normalize();return _v1.dot(_v2)>.06}

function ringTexture(){
  // 瞄准环：细实线圆 + 四个方位刻度。深色描边打底，保证白天云层/海面耀斑上也清晰。
  var size=256,c=document.createElement('canvas');c.width=c.height=size;var x=c.getContext('2d');x.translate(size/2,size/2);x.lineCap='round';
  function stroke(color,width,alpha,shadowBlur){
    x.save();x.globalAlpha=alpha;x.strokeStyle=color;x.lineWidth=width;
    if(shadowBlur){x.shadowColor='rgba(2,8,17,.9)';x.shadowBlur=shadowBlur}
    x.beginPath();x.arc(0,0,86,0,Math.PI*2);x.stroke();
    for(var i=0;i<4;i++){var a=i*Math.PI/2;x.beginPath();x.moveTo(Math.cos(a)*97,Math.sin(a)*97);x.lineTo(Math.cos(a)*112,Math.sin(a)*112);x.stroke()}
    x.restore();
  }
  stroke('rgba(2,8,17,.95)',20,.55,7);
  stroke('#ffffff',9,.98,0);
  var t=new THREE.CanvasTexture(c);t.needsUpdate=true;return t
}
function haloTexture(){
  var c=document.createElement('canvas');c.width=c.height=128;var x=c.getContext('2d'),g=x.createRadialGradient(64,64,0,64,64,64);
  g.addColorStop(0,'rgba(255,255,255,.84)');g.addColorStop(.22,'rgba(255,255,255,.28)');g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g;x.fillRect(0,0,128,128);return new THREE.CanvasTexture(c)
}
function rippleTexture(){
  var c=document.createElement('canvas');c.width=c.height=128;var x=c.getContext('2d');x.translate(64,64);x.strokeStyle='rgba(255,255,255,.95)';x.lineWidth=4;x.beginPath();x.arc(0,0,50,0,Math.PI*2);x.stroke();x.globalAlpha=.35;x.lineWidth=12;x.beginPath();x.arc(0,0,50,0,Math.PI*2);x.stroke();return new THREE.CanvasTexture(c)
}
function spawnRipple(p){
  if(reduce||!sceneAvailable||!rippleMap||!p||!p.v||summaryActive())return;
  var mat=new THREE.SpriteMaterial({map:rippleMap,color:0xF3F6F8,transparent:true,opacity:.9,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
  var sprite=new THREE.Sprite(mat);sprite.position.copy(p.v);sprite.renderOrder=7;scene.add(sprite);
  ripples.push({sprite:sprite,born:performance.now(),duration:820});
}
function updateRipples(now){
  if(!ripples.length||!camera)return;
  var pixelScale=2*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight);
  for(var i=ripples.length-1;i>=0;i--){
    var r=ripples[i],t=(now-r.born)/r.duration;
    if(t>=1){if(r.sprite.parent)scene.remove(r.sprite);r.sprite.material.dispose();ripples.splice(i,1);continue}
    var ease=1-Math.pow(1-t,3),d=camera.position.distanceTo(r.sprite.position),s=d*pixelScale*(8+ease*76);
    r.sprite.scale.set(s,s,1);r.sprite.material.opacity=Math.max(0,1-t)*.85;
  }
}
function starTexture(){
  var c=document.createElement('canvas');c.width=c.height=32;var x=c.getContext('2d'),g=x.createRadialGradient(16,16,0,16,16,16);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.25,'rgba(255,255,255,.65)');g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g;x.fillRect(0,0,32,32);return new THREE.CanvasTexture(c)
}

function updateTerritory(){
  if(!territoryGroup)return;
  var code=activeCode||null;
  if(territoryCode===code)return;
  territoryCode=code;
  territoryGroup.children.slice().forEach(function(obj){
    territoryGroup.remove(obj);
    if(obj.geometry)obj.geometry.dispose();
    if(obj.material)obj.material.dispose();
  });
  if(!code)return;
  var shapes=(typeof COUNTRY_SHAPES!=='undefined'&&COUNTRY_SHAPES&&COUNTRY_SHAPES.countries)?COUNTRY_SHAPES.countries[code]:null;
  if(!shapes||!shapes.rings)return;
  var accent=(REGIONS[code]||[])[1]||'#8FC7FF';
  // 所有环合并成两段线（亮线 + 外圈柔光），加拿大 103 环也从 206 次绘制降到 2 次
  var segs=[];
  shapes.rings.forEach(function(ring){
    if(!ring||ring.length<3)return;
    for(var i=0;i<ring.length;i++){var a=ring[i],b=ring[(i+1)%ring.length];segs.push(a[0],a[1],b[0],b[1])}
  });
  if(!segs.length)return;
  [[1.0135,.95,6],[1.021,.32,5]].forEach(function(cfg){
    var pts=new Float32Array(segs.length/2*3);
    for(var i=0,j=0;i<segs.length;i+=2,j+=3){var v=latLon(segs[i],segs[i+1],cfg[0]);pts[j]=v.x;pts[j+1]=v.y;pts[j+2]=v.z}
    var geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.BufferAttribute(pts,3));
    var mat=new THREE.LineBasicMaterial({color:new THREE.Color(accent),transparent:true,opacity:cfg[1],depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending});
    var lines=new THREE.LineSegments(geom,mat);lines.renderOrder=cfg[2];territoryGroup.add(lines);
  });
}

function updateMarkers(now){
  if(!sceneAvailable||!camera)return;
  if(summaryActive()){POINTS_DATA.forEach(function(p){if(p.marker){p.marker.visible=false;p.ring.visible=false;p.halo.visible=false}});return}
  var pixelScale=2*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight);
  var world=!activeCode;
  var nowMs=now||0;
  POINTS_DATA.forEach(function(p){
    if(!p.marker)return;
    var active=p.code===activeCode;
    var related=activeEvent&&EVENTS[activeEvent]&&EVENTS[activeEvent].codes.indexOf(p.code)!==-1;
    var hot=p===hovered;
    // 悬停进度：0→1 约 200ms，环/光晕随之缩放淡入淡出，避免硬切
    var hoverT=p._hover||0,targetHot=hot?1:0;
    if(hoverT!==targetHot){
      hoverT+=(targetHot-hoverT)*(reduce?1:.24);
      if(Math.abs(targetHot-hoverT)<.002)hoverT=targetHot;
      p._hover=hoverT;
    }
    var hoverEase=hoverT*hoverT*(3-2*hoverT);
    var hoverOn=hot||hoverT>.002;
    var visible=front(p)&&(active||related||hot||world||hoverT>.002);
    var decorated=active||related||hoverOn;
    p.ring.visible=visible&&decorated;p.halo.visible=visible&&decorated;p.marker.visible=visible;
    p.marker.material.color.copy(active?p.accentColor:(related?COL_RELATED:(hot||hoverEase>.45?COL_HOVER:COL_WORLD)));
    var ringColor=active?p.accentColor:(related?COL_RELATED:(hoverOn?p.accentColor:COL_HOVER));
    p.ring.material.color.copy(ringColor);
    p.halo.material.color.copy(ringColor);
    var distance=camera.position.distanceTo(p.marker.position),worldPixel=distance*pixelScale;
    var corePx=active?1.05:(hot?1.0:(related?.8:(world?.46:.62)));
    var target=worldPixel*corePx/.008;
    var k=reduce?1:.18;
    p.marker.scale.lerp(_v3.set(target,target,target),k);
    var mobileEvt=window.innerWidth<=760&&activeEvent;
    var ringPx=active?34:(related?(mobileEvt?26:22)*(1+.12*hoverEase):(24+10*hoverEase));
    var pulse=active&&!reduce?1+.06*Math.sin(nowMs/470):1;
    var ringScale=worldPixel*ringPx*(active?pulse:1);
    p.ring.scale.set(ringScale,ringScale,1);
    if(active&&!reduce){
      var last=p._spinAt===undefined?nowMs:p._spinAt;
      p._spin=(p._spin||0)+Math.min(64,Math.max(0,nowMs-last))*.00035;
      p.ring.material.rotation=p._spin;
    }
    p._spinAt=nowMs;
    p.ring.material.opacity=active?.95:(related?.82:(.88*hoverEase));
    var haloPx=active?62:(related?(mobileEvt?48:40)*(1+.1*hoverEase):(34+20*hoverEase));
    p.halo.scale.set(worldPixel*haloPx,worldPixel*haloPx,1);
    p.halo.material.opacity=active?.32:(related?(mobileEvt?.36:.26):(.2*hoverEase));
  });
}

var ARC_SEGMENTS=80;
var ARC_VERT=`
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aProgress;
  attribute float aDelay;
  attribute float aSeed;
  attribute float aBand;
  uniform float uPixelScale;
  uniform float uCorePx;
  uniform float uGlowPx;
  varying float vSide;
  varying float vProgress;
  varying float vDelay;
  varying float vSeed;
  varying float vBand;
  void main(){
    vec3 T=normalize(aTangent);
    vec3 toCam=cameraPosition-position;
    float dist=length(toCam);
    vec3 Vd=toCam/max(dist,0.0001);
    vec3 S=cross(T,Vd);
    float sl=length(S);
    S=sl>0.0001?S/sl:vec3(0.0);
    float widthPx=mix(uGlowPx,uCorePx,aBand);
    float w=dist*uPixelScale*widthPx*0.5;
    vec3 p=position+S*(aSide*w);
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
    vSide=aSide;vProgress=aProgress;vDelay=aDelay;vSeed=aSeed;vBand=aBand;
  }
`;
var ARC_FRAG=`
  uniform float uTime;
  uniform float uElapsed;
  uniform float uFlow;
  uniform vec3 uCoreColor;
  uniform vec3 uGlowColor;
  uniform vec3 uPacketColor;
  varying float vSide;
  varying float vProgress;
  varying float vDelay;
  varying float vSeed;
  varying float vBand;
  void main(){
    float reveal=clamp((uElapsed-vDelay)/0.62,0.0,1.0);
    float front=1.0-pow(1.0-reveal,3.0);
    if(vProgress>front)discard;
    float head=smoothstep(0.0,0.035,front-vProgress);
    float ends=smoothstep(0.0,0.045,vProgress)*smoothstep(1.0,0.94,vProgress);
    float fade=head*ends;
    if(fade<=0.001)discard;
    // 两束错峰的流光，从锚点方向向目标方向流动
    float speed=0.22+0.07*fract(vSeed*5.13);
    float posA=fract(uTime*speed+vSeed);
    float posB=fract(uTime*speed*0.83+vSeed+0.5);
    float dA=abs(vProgress-posA);dA=min(dA,1.0-dA);
    float dB=abs(vProgress-posB);dB=min(dB,1.0-dB);
    float packet=(exp(-(dA*dA)/0.004)+exp(-(dB*dB)/0.004))*uFlow;
    packet=clamp(packet,0.0,1.0)*smoothstep(0.5,1.0,reveal);
    float x=abs(vSide);
    vec3 col;
    float alpha;
    if(vBand>0.5){
      float edge=1.0-smoothstep(0.35,1.0,x);
      col=mix(uCoreColor,uPacketColor,packet*0.9);
      alpha=edge*(0.7+0.3*packet)*fade;
    }else{
      float edge=pow(max(1.0-x,0.0),2.4);
      col=mix(uGlowColor,uPacketColor,packet*0.55);
      alpha=edge*(0.16+0.6*packet)*fade;
    }
    if(alpha<0.004)discard;
    gl_FragColor=vec4(col,alpha);
  }
`;
function initArcSystem(){
  arcUniforms={
    uPixelScale:{value:0.001},
    uTime:{value:0},
    uElapsed:{value:0},
    uFlow:{value:1},
    uCorePx:{value:2.4},
    uGlowPx:{value:10.0},
    uCoreColor:{value:new THREE.Color(0xf2c56c)},
    uGlowColor:{value:new THREE.Color(0xe8b34b)},
    uPacketColor:{value:new THREE.Color(0xffe9b4)}
  };
  arcMat=new THREE.ShaderMaterial({
    uniforms:arcUniforms,
    vertexShader:ARC_VERT,
    fragmentShader:ARC_FRAG,
    transparent:true,
    depthWrite:false,
    depthTest:true,
    side:THREE.DoubleSide,
    blending:THREE.NormalBlending,
    toneMapped:false
  });
  arcMesh=new THREE.Mesh(new THREE.BufferGeometry(),arcMat);
  arcMesh.frustumCulled=false;
  arcMesh.renderOrder=4;
  arcMesh.visible=false;
  arcGroup.add(arcMesh);
}
function clearArcs(){
  if(arcMesh)arcMesh.visible=false;
  arcState=null;
}
function makeEventCurve(a,b){
  var start=a.clone().normalize(),end=b.clone().normalize();
  var omega=Math.acos(Math.max(-1,Math.min(1,start.dot(end)))),sinOmega=Math.sin(omega);
  var height=.06+omega*.16;
  return{getPoint:function(t,out){
    var dir=out||new THREE.Vector3();
    if(omega<.0001)dir.copy(start);
    else if(Math.abs(sinOmega)<.0001){
      var up=Math.abs(start.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
      var axis=new THREE.Vector3().crossVectors(start,up).normalize();
      dir.copy(start).applyAxisAngle(axis,omega*t);
    }else{
      dir.copy(start).multiplyScalar(Math.sin((1-t)*omega)/sinOmega).addScaledVector(end,Math.sin(t*omega)/sinOmega).normalize();
    }
    return dir.multiplyScalar(1.016+Math.sin(Math.PI*t)*height);
  }};
}
function chooseEventAnchor(codes){
  var list=codes.map(function(code){var p=BY_CODE[code];return p&&p.v?code:null}).filter(Boolean);
  if(list.length<2)return list[0]||null;
  var dirs=list.map(function(code){return BY_CODE[code].v.clone().normalize()});
  var best=list[0],bestScore=Infinity;
  for(var i=0;i<list.length;i++){
    var maxA=0,sumA=0;
    for(var j=0;j<list.length;j++){
      if(i===j)continue;
      var dot=Math.max(-1,Math.min(1,dirs[i].dot(dirs[j])));
      var ang=Math.acos(dot);
      if(ang>maxA)maxA=ang;
      sumA+=ang;
    }
    // 最小化最远角距，略偏向平均距离更小的中心国
    var score=maxA+(sumA/list.length)*.18;
    if(score<bestScore){bestScore=score;best=list[i]}
  }
  return best;
}
function buildArcGeometry(anchorCode,targetCodes){
  var anchor=BY_CODE[anchorCode];
  var a=anchor.v.clone().normalize().multiplyScalar(1.016);
  var positions=[],tangents=[],sides=[],progress=[],delays=[],seeds=[],bands=[];
  function pushVertex(pt,tan,side,t,delay,seed,band){
    positions.push(pt.x,pt.y,pt.z);
    tangents.push(tan.x,tan.y,tan.z);
    sides.push(side);progress.push(t);delays.push(delay);seeds.push(seed);bands.push(band);
  }
  targetCodes.forEach(function(code,j){
    var target=BY_CODE[code];if(!target)return;
    var b=target.v.clone().normalize().multiplyScalar(1.016);
    var curve=makeEventCurve(a,b),pts=[];
    for(var i=0;i<=ARC_SEGMENTS;i++)pts.push(curve.getPoint(i/ARC_SEGMENTS));
    var tan=[];
    for(var i=0;i<=ARC_SEGMENTS;i++){
      var prev=pts[Math.max(0,i-1)],next=pts[Math.min(ARC_SEGMENTS,i+1)];
      var t=new THREE.Vector3().subVectors(next,prev);
      if(t.lengthSq()<1e-10)t.set(0,1,0);
      tan.push(t.normalize());
    }
    var delay=j*.09;
    var seed=(j*.137+anchorCode.charCodeAt(0)*.011)%1;
    // band 0 = 柔光外沿，band 1 = 金色细芯；同一几何体一次绘制
    for(var band=0;band<2;band++){
      for(var i=0;i<ARC_SEGMENTS;i++){
        var t0=i/ARC_SEGMENTS,t1=(i+1)/ARC_SEGMENTS;
        var pA=pts[i],pB=pts[i+1],tA=tan[i],tB=tan[i+1];
        pushVertex(pA,tA,-1,t0,delay,seed,band);
        pushVertex(pA,tA,1,t0,delay,seed,band);
        pushVertex(pB,tB,1,t1,delay,seed,band);
        pushVertex(pA,tA,-1,t0,delay,seed,band);
        pushVertex(pB,tB,1,t1,delay,seed,band);
        pushVertex(pB,tB,-1,t1,delay,seed,band);
      }
    }
  });
  var geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('aTangent',new THREE.Float32BufferAttribute(tangents,3));
  geo.setAttribute('aSide',new THREE.Float32BufferAttribute(sides,1));
  geo.setAttribute('aProgress',new THREE.Float32BufferAttribute(progress,1));
  geo.setAttribute('aDelay',new THREE.Float32BufferAttribute(delays,1));
  geo.setAttribute('aSeed',new THREE.Float32BufferAttribute(seeds,1));
  geo.setAttribute('aBand',new THREE.Float32BufferAttribute(bands,1));
  return geo;
}
function buildArcs(id){
  clearArcs();if(!id||!EVENTS[id]||!arcMesh)return;
  var codes=(EVENTS[id].codes||[]).filter(function(code){return !!BY_CODE[code]&&BY_CODE[code].v});
  if(codes.length<2)return;
  var anchorCode=chooseEventAnchor(codes)||codes[0];
  var anchor=BY_CODE[anchorCode];
  var others=codes.filter(function(c){return c!==anchorCode}).sort(function(a,b){
    return anchor.v.dot(BY_CODE[b].v)-anchor.v.dot(BY_CODE[a].v);
  }).slice(0,7);
  if(!others.length)return;
  var key=id+'|'+anchorCode+'|'+others.join(',');
  var geo=arcGeoCache[key];
  if(!geo){geo=buildArcGeometry(anchorCode,others);arcGeoCache[key]=geo}
  arcMesh.geometry=geo;
  arcMesh.visible=true;
  var born=performance.now()+(cameraTween?Math.min(650,cameraTween.duration*.45):0);
  arcState={id:id,key:key,born:born};
  updateArcs(performance.now());
}
function updateArcs(now){
  if(!arcMesh||!arcMesh.visible||!arcUniforms)return;
  var pixelScale=2*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight);
  arcUniforms.uPixelScale.value=pixelScale;
  arcUniforms.uElapsed.value=reduce?10:Math.max(-1,(now-(arcState?arcState.born:now))/1000);
  arcUniforms.uTime.value=reduce?0:now/1000;
  arcUniforms.uFlow.value=reduce?0:1;
}
function clearEvent(){
  activeEvent=null;pinnedEvent=null;eventView=null;
  $$('.related').forEach(function(b){b.setAttribute('aria-pressed','false')});
  if(eventSummary){eventSummary.hidden=true;eventSummary.textContent=''}
  clearArcs();updateMarkers(performance.now());measureUi();
}
function renderEvent(){
  $$('.related').forEach(function(b){b.setAttribute('aria-pressed',String(Boolean(pinnedEvent)&&b.dataset.event===pinnedEvent))});
  if(activeEvent&&EVENTS[activeEvent]){
    var event=EVENTS[activeEvent],summary=eventSummary;
    if(summary){
      summary.textContent='';
      var strong=document.createElement('strong');strong.textContent=event.label||'';summary.appendChild(strong);
      var count=document.createElement('span');count.className='event-count';
      count.appendChild(document.createTextNode((event.count||(event.codes||[]).length)+' 国样本同报 '));
      var codes=(event.codes||[]).slice();codes.forEach(function(code,index){
        var p=BY_CODE[code];if(!p)return;
        var btn=document.createElement('button');btn.type='button';btn.className='event-country';btn.textContent=p.name;btn.title=p.name;btn.setAttribute('aria-label',p.name+'，切换国家');
        btn.addEventListener('click',function(ev){ev.stopPropagation();var id=activeEvent;selectCountry(code,true,true);if(id)pinEvent(id)});
        count.appendChild(btn);
        if(index<codes.length-1)count.appendChild(document.createTextNode('、'));
      });
      summary.appendChild(count);
      var close=document.createElement('button');close.type='button';close.className='event-close';close.setAttribute('aria-label','关闭同报提示');close.textContent='×';
      close.addEventListener('click',function(ev){ev.stopPropagation();if(playback.active)pausePlayback(true);clearEvent()});summary.appendChild(close);
      summary.hidden=false;
    }
    buildArcs(activeEvent);
  }else{
    if(eventSummary){eventSummary.hidden=true;eventSummary.textContent=''}
    clearArcs();
  }
  updateMarkers(performance.now());measureUi();
}
function setEvent(id,pin){
  if(!id||!EVENTS[id])return;
  if(!pin&&(suppressHoverEvent||summaryActive()))return;
  markInteraction();hideHint();
  if(pin){pinnedEvent=pinnedEvent===id?null:id;activeEvent=pinnedEvent}
  else if(pinnedEvent)return;
  else activeEvent=id;
  eventView=null;renderEvent();
  if(pin&&pinnedEvent){measureUi();eventShotCache={};frameEvent(pinnedEvent,0)}
  if(pin&&!pinnedEvent){
    if(activeCode)flyTo(activeCode,false);
    else flyTo(null,true);
  }
}
function pinEvent(id){if(!id||!EVENTS[id])return;pinnedEvent=id;activeEvent=id;var shots=buildEventShots(id);eventView={id:id,shots:shots,index:0};renderEvent()}
function clearHoverEvent(){if(pinnedEvent)return;activeEvent=null;eventView=null;if(eventSummary)eventSummary.hidden=true;clearArcs();updateMarkers(performance.now());measureUi()}

function updatePlaybackToggle(){
  if(!playbackToggle)return;
  playbackToggle.textContent=playback.paused?'继续':'暂停';
  playbackToggle.setAttribute('aria-label',playback.paused?'继续导览':'暂停导览');
}
function buildPlaybackChapters(){
  if(!playbackChapters)return;
  playbackChapters.textContent='';
  playback.stops.forEach(function(stop,index){
    var button=document.createElement('button');button.type='button';button.className='playback-chapter';
    button.setAttribute('aria-label','第 '+(index+1)+' 个镜头：'+(EVENTS[stop.id].label||'')+(stop.shotCount>1?'，视角 '+(stop.shotIndex+1)+' / '+stop.shotCount:''));
    button.appendChild(document.createElement('i'));
    button.addEventListener('click',function(){enterPlaybackChapter(index);if(!reduce)playback.paused=false;updatePlaybackToggle()});
    playbackChapters.appendChild(button);
  });
}
function updatePlaybackUI(){
  var stop=playback.stops[playback.index];if(!stop)return;
  var id=stop.id,event=EVENTS[id],eventIndex=playback.events.indexOf(id);
  if(playbackTitle&&event)playbackTitle.textContent=event.label||'';
  if(playbackKicker)playbackKicker.textContent='本期导览 · 事件 '+String(eventIndex+1).padStart(2,'0')+' / '+String(playback.events.length).padStart(2,'0')+(stop.shotCount>1?' · 视角 '+(stop.shotIndex+1)+' / '+stop.shotCount:'')+(playback.manual?' · 已接管':'');
  $$('.overview-event').forEach(function(row){row.classList.toggle('is-playing',row.dataset.event===id)});
  if(playbackChapters)Array.prototype.forEach.call(playbackChapters.children,function(chapter,index){
    chapter.classList.toggle('is-done',index<playback.index);
    var bar=chapter.querySelector('i');if(bar)bar.style.transform='scaleX('+(index<playback.index?1:0)+')';
  });
  updatePlaybackToggle();
}
function enterPlaybackChapter(index){
  if(!playback.stops.length)return;
  playback.index=(index+playback.stops.length)%playback.stops.length;
  var stop=playback.stops[playback.index],id=stop.id;
  playback.duration=stop.shotCount>1?6500:9000;
  pinnedEvent=id;activeEvent=id;eventView=null;
  renderEvent();measureUi();eventShotCache={};frameEvent(id,stop.shotIndex);updatePlaybackUI();
  playback.remaining=playback.duration;
  playback.nextAt=performance.now()+playback.duration;
}
function startPlayback(){
  playback.events=$$('.overview-event-link').map(function(btn){return btn.dataset.event}).filter(function(id){return !!EVENTS[id]});
  if(!playback.events.length||!playbackBar)return;
  playback.active=true;playback.paused=reduce;playback.manual=false;
  body.classList.add('is-playing');playbackBar.hidden=false;measureUi();eventShotCache={};
  playback.stops=[];
  playback.events.forEach(function(id){buildEventShots(id).forEach(function(shot,shotIndex){playback.stops.push({id:id,shotIndex:shotIndex,shotCount:buildEventShots(id).length})})});
  if(playbackChapters)playbackChapters.style.gridTemplateColumns='repeat('+playback.stops.length+',minmax(0,1fr))';
  buildPlaybackChapters();enterPlaybackChapter(0);updatePlaybackToggle();
}
function pausePlayback(manual){
  if(!playback.active)return;
  if(!playback.paused)playback.remaining=Math.max(0,playback.nextAt-performance.now());
  playback.paused=true;playback.manual=manual!==false;
  updatePlaybackUI();
}
function resumePlayback(){
  if(!playback.active)return;
  playback.paused=false;playback.manual=false;
  playback.nextAt=performance.now()+(playback.remaining||playback.duration);
  updatePlaybackUI();
}
function stopPlayback(silent){
  if(!playback.active)return;
  playback.active=false;playback.paused=false;playback.manual=false;
  body.classList.remove('is-playing');if(playbackBar)playbackBar.hidden=true;measureUi();eventShotCache={};
  $$('.overview-event.is-playing').forEach(function(row){row.classList.remove('is-playing')});
  if(!silent){
    clearEvent();
    if(activeCode)flyTo(activeCode,false);else flyTo(null,true);
  }
}

function updateLocation(){
  var p=point(activeCode);if(!p)return;
  var readout=locationReadout;
  if(readout){readout.classList.remove('is-changing');void readout.offsetWidth;readout.classList.add('is-changing')}
  var nameEl=$('#location-name'),coordEl=$('#location-coordinates');
  if(nameEl)nameEl.textContent=p.name;
  if(coordEl)coordEl.textContent=Math.abs(p.lat).toFixed(0)+'°'+(p.lat>=0?'N':'S')+'　'+Math.abs(p.lon).toFixed(0)+'°'+(p.lon>=0?'E':'W');
  document.documentElement.style.setProperty('--signal',(REGIONS[p.code]||[])[1]||'#8FC7FF');
  var desc=$('#scene-description');if(desc)desc.textContent='本次快照覆盖 '+COUNTRY_TOTAL+' 国。当前 '+p.name+'，'+(COUNTS[p.code]||0)+' 条头条';
  moveNavCursor();
}
function moveNavCursor(){
  var a=null;choices.forEach(function(x){if(x.dataset.code===activeCode)a=x});
  var cursor=$('.nav-cursor');if(!a||!cursor||!countryIndex){if(cursor)cursor.style.opacity='0';return}
  cursor.style.opacity='1';
  cursor.style.width=Math.max(22,a.offsetWidth-20)+'px';
  cursor.style.transform='translateX('+(a.offsetLeft+10)+'px)';
  var targetLeft=Math.max(0,a.offsetLeft-(countryIndex.clientWidth-a.offsetWidth)/2);
  if(countryIndex.scrollTo)countryIndex.scrollTo({left:targetLeft,behavior:reduce?'auto':'smooth'});else countryIndex.scrollLeft=targetLeft;
}
function scrollContentToTop(){
  if(storyPanel&&storyPanel.scrollTo)storyPanel.scrollTo({top:0,behavior:reduce?'auto':'smooth'});else if(storyPanel)storyPanel.scrollTop=0;
}
function swapCountry(code,keepEvent,initial){
  var token=++selectionToken;
  var old=articles.filter(function(a){return a.classList.contains('is-current')})[0];
  var next=articles.filter(function(a){return a.dataset.code===code})[0];
  if(!next)return;
  activeCode=code;
  choices.forEach(function(a){var on=a.dataset.code===code;a.classList.toggle('is-on',on);a.setAttribute('aria-current',on?'true':'false')});
  if(!keepEvent)clearEvent();
  hovered=null;if(hoverLabel)hoverLabel.classList.remove('is-visible');
  updateLocation();
  document.title=next.querySelector('h2').textContent+' · 世界头条切片';
  try{history.replaceState(null,'','#'+code)}catch(_){}
  if(old===next){if(!initial)scrollContentToTop();return}
  var finish=function(){if(token!==selectionToken)return;if(old)old.classList.remove('is-current','is-leaving');next.classList.add('is-current');measureUi()};
  if(old&&!reduce){old.classList.add('is-leaving');setTimeout(finish,190)}else finish();
  if(!initial)scrollContentToTop();
  requestAnimationFrame(measureUi);
}
function showWorldOverview(){
  clearHover();clearEvent();
  activeCode=null;
  body.classList.add('is-world-view');
  body.classList.remove('is-zoomed');
  articles.forEach(function(a){a.classList.remove('is-current','is-leaving')});
  choices.forEach(function(a){a.classList.remove('is-on');a.setAttribute('aria-current','false')});
  var cursor=$('.nav-cursor');if(cursor)cursor.style.opacity='0';
  document.title='世界头条切片';
  try{history.replaceState(null,'',location.href.split('#')[0])}catch(_){}
  document.documentElement.style.setProperty('--signal','#8FC7FF');
  var desc=$('#scene-description');
  if(desc)desc.textContent='本次快照覆盖 '+COUNTRY_TOTAL+' 国。当前为世界总览，选择国家查看头条';
  if(storyPanel){if(storyPanel.scrollTo)storyPanel.scrollTo({top:0,behavior:'auto'});else storyPanel.scrollTop=0}
  requestAnimationFrame(measureUi);
}
function selectCountry(code,zoom,keepEvent){
  if(!point(code))return;
  closeStoryDialog(true);
  if(playback.active)stopPlayback(true);
  body.classList.remove('is-world-view');
  swapCountry(code,keepEvent,false);
  if(sceneAvailable)body.classList.toggle('is-zoomed',zoom!==false);
  if(sceneAvailable&&sceneStarted)flyTo(code,zoom===false);
  spawnRipple(point(code));
  if(body.classList.contains('is-globe-mode'))showCountryIntro(code);else hideCountryIntro();
}
function worldView(){
  closeStoryDialog(true);
  hideCountryIntro();
  if(playback.active)stopPlayback(true);
  clearHover();
  showWorldOverview();
  if(sceneAvailable&&sceneStarted)flyTo(null,true);
}
function toggleGlobeMode(){
  if(!sceneAvailable||!globeToggle)return;
  closeStoryDialog(true);
  hideCountryIntro();
  var on=!body.classList.contains('is-globe-mode');
  body.classList.toggle('is-globe-mode',on);
  globeToggle.textContent=on?'返回阅读':'专注地球';
  globeToggle.setAttribute('aria-pressed',String(on));
  if(on)clearHover()
  requestAnimationFrame(measureUi);
}

function settleControls(){
  if(!controls)return;
  var damping=controls.enableDamping,auto=controls.autoRotate;
  controls.enableDamping=false;controls.autoRotate=false;controls.update();
  controls.enableDamping=damping;controls.autoRotate=auto;
}
function flyVector(endDir,endDist,world){
  if(!sceneAvailable||!camera)return;
  settleControls();
  endDir=endDir.clone().normalize();
  var startDir=camera.position.clone().normalize(),startDist=camera.position.length();
  if(reduce){camera.position.copy(endDir.multiplyScalar(endDist));camera.lookAt(0,0,0);controls.update();cameraTween=null;return}
  var dot=Math.max(-1,Math.min(1,startDir.dot(endDir))),angle=Math.acos(dot);
  if(dot>.99995&&Math.abs(startDist-endDist)<.012){cameraTween=null;return}
  var rotation=new THREE.Quaternion().setFromUnitVectors(startDir,endDir);
  var startZoomed=startDist<2.2;
  cameraTween={start:performance.now(),duration:world?Math.min(1500,950+angle*280):(startZoomed?1300:1450),startDir:startDir,startDist:startDist,rotation:rotation,world:world,startZoomed:startZoomed,angle:angle,endDist:endDist};
  markInteraction();
}
function flyTo(code,world){
  if(!sceneAvailable||!camera)return;
  var p=world?null:point(code);if(!world&&!p)return;
  var endDir=world?camera.position.clone().normalize():p.v.clone().normalize();
  flyVector(endDir,world?worldDistance:countryDistance,world);
}
function computeEventShot(codes){
  var points=codes.map(function(code){return BY_CODE[code]}).filter(function(p){return p&&p.v});
  if(!points.length)return{codes:codes.slice(),dir:null,distance:worldDistance,angle:0};
  var dirs=points.map(function(p){return p.v.clone().normalize()});
  var sum=new THREE.Vector3();dirs.forEach(function(dir){sum.add(dir)});
  var candidates=[];
  if(sum.lengthSq()>.0001)candidates.push(sum.clone().normalize());
  dirs.forEach(function(dir){candidates.push(dir)});
  for(var i=0;i<dirs.length;i++)for(var j=i+1;j<dirs.length;j++){
    var mid=dirs[i].clone().add(dirs[j]);if(mid.lengthSq()>.0001)candidates.push(mid.normalize());
  }
  var best=null,bestAngle=Infinity;
  candidates.forEach(function(dir){
    var maxAngle=0;dirs.forEach(function(p){maxAngle=Math.max(maxAngle,Math.acos(Math.max(-1,Math.min(1,dir.dot(p)))))});
    if(maxAngle<bestAngle){bestAngle=maxAngle;best=dir}
  });
  if(!best)best=dirs[0];
  var fit=Math.min(1.31,bestAngle+.14);
  var dist=Math.max(3.05,Math.min(5.35,1/Math.cos(fit)));
  if(MOBILE_VIEW)dist*=worldDistance/3.4;
  return{codes:codes.slice(),dir:best,distance:dist,angle:bestAngle};
}
function fitShotToScreen(shot){
  if(!camera||!shot.dir||!shot.codes.length)return shot;
  var w=innerWidth,h=innerHeight,mobile=w<=760;
  var safe={
    left:mobile?30:48,
    right:mobile?w-30:(ui.panel?ui.panel.left-48:w-48),
    top:(ui.topbar?ui.topbar.bottom:90)+(mobile?18:70),
    bottom:mobile?(ui.panel?ui.panel.top-18:h-120):(ui.nav?ui.nav.top-60:h-110)
  };
  if(ui.summary){
    if(mobile&&ui.summary.top<h*.45)safe.top=Math.max(safe.top,ui.summary.bottom+12);
    else if(mobile)safe.bottom=Math.min(safe.bottom,ui.summary.top-12);
    else safe.top=Math.max(safe.top,ui.summary.bottom+18);
  }
  if(playback.active&&playbackBar&&!playbackBar.hidden){var playbackRect=playbackBar.getBoundingClientRect();safe.bottom=Math.min(safe.bottom,playbackRect.top-14)}
  if(safe.right-safe.left<120||safe.bottom-safe.top<90)return shot;
  var base=shot.dir.clone().normalize();
  var up=Math.abs(base.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
  var axisA=new THREE.Vector3().crossVectors(base,up).normalize();
  var axisB=new THREE.Vector3().crossVectors(base,axisA).normalize();
  var probe=camera.clone();
  if(Math.abs(viewOffsetTargetX)>.01||Math.abs(viewOffsetTargetY)>.01)probe.setViewOffset(w,h,viewOffsetTargetX,viewOffsetTargetY,w,h);
  else probe.clearViewOffset();
  var distances=[],baseD=MOBILE_VIEW?worldDistance:3.4;
  [1,1.12,1.24,1.36,1.48,1.62].forEach(function(r){var d=Math.round(baseD*r*100)/100;if(distances.indexOf(d)===-1)distances.push(d)});
  if(shot.distance){var sd=Math.round(Math.min(MOBILE_VIEW?11.5:5.55,Math.max(MOBILE_VIEW?4:2.6,shot.distance))*100)/100;if(distances.indexOf(sd)===-1)distances.push(sd);}
  distances.sort(function(a,b){return a-b});
  var angles=[0,.16,-.16,.32,-.32,.48,-.48],best=null,fallback=null;
  for(var ai=0;ai<angles.length;ai++)for(var bi=0;bi<angles.length;bi++){
    var dir=base.clone().applyAxisAngle(axisA,angles[ai]).applyAxisAngle(axisB,angles[bi]).normalize();
    for(var di=0;di<distances.length;di++){
      var distance=distances[di];probe.position.copy(dir.clone().multiplyScalar(distance));probe.lookAt(0,0,0);probe.updateMatrixWorld(true);
      var overflow=0;
      shot.codes.forEach(function(code){
        var p=BY_CODE[code];if(!p||!p.v)return;
        var v=p.v.clone().project(probe),x=(v.x*.5+.5)*w,y=(-v.y*.5+.5)*h;
        if(v.z<-1||v.z>1||dir.dot(p.v.clone().normalize())<.06)overflow+=1000;
        overflow+=Math.max(0,safe.left-x)+Math.max(0,x-safe.right)+Math.max(0,safe.top-y)+Math.max(0,y-safe.bottom);
      });
      var turn=Math.abs(angles[ai])+Math.abs(angles[bi]);
      if(overflow<1){
        var score=distance+turn*.7;
        if(!best||score<best.score)best={dir:dir,distance:distance,score:score};
        break;
      }
      var fallbackScore=overflow*100+distance+turn;
      if(!fallback||fallbackScore<fallback.score)fallback={dir:dir,distance:distance,score:fallbackScore};
    }
  }
  var fitted=best||fallback;
  if(!fitted)return shot;
  return{codes:shot.codes.slice(),dir:fitted.dir,distance:fitted.distance,angle:shot.angle};
}
function buildEventShots(id){
  if(eventShotCache[id])return eventShotCache[id];
  if(!EVENTS[id])return[];
  var codes=(EVENTS[id].codes||[]).filter(function(code){return BY_CODE[code]});
  var shots=[fitShotToScreen(computeEventShot(codes))];
  eventShotCache[id]=shots;return shots;
}
function frameEvent(id,index){
  if(!EVENTS[id])return;
  var shots=buildEventShots(id);if(!shots.length)return;
  index=0;
  eventView={id:id,shots:shots,index:index};
  if(!sceneAvailable||!camera)return;
  var shot=shots[index];if(shot.dir)flyVector(shot.dir,shot.distance,true);
}

function initScene(){
  var lowPower=window.innerWidth<=760;
  var conn=navigator.connection||navigator.mozConnection||navigator.webkitConnection||null;
  var lite=lowPower||(conn&&(conn.saveData===true||/^(slow-2g|2g)$/.test(conn.effectiveType||'')))||(typeof navigator.hardwareConcurrency==='number'&&navigator.hardwareConcurrency>0&&navigator.hardwareConcurrency<=4);
  var tier=lite?'1k':'2k';
  var assetBase=(typeof IMMERSIVE_ASSET_BASE!=='undefined'&&IMMERSIVE_ASSET_BASE)?IMMERSIVE_ASSET_BASE:'assets/immersive/';
  var texBase=assetBase+'textures/';
  renderer=new THREE.WebGLRenderer({antialias:!lowPower,alpha:false,powerPreference:'high-performance'});
  var initRatioCap=lowPower?1.5:2;
  perf.cap=initRatioCap;perf.initCap=initRatioCap;perf.down=false;perf.lock=false;perf.strikes=0;perf.frames=0;perf.accum=0;perf.coolUntil=performance.now()+1500;perf.pending=null;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,perf.cap));
  renderer.setSize(innerWidth,innerHeight);
  renderer.outputEncoding=THREE.sRGBEncoding;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.08;
  renderer.setClearColor(0x020811,1);
  var canvas=renderer.domElement;
  canvas.tabIndex=0;canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','可拖动地球。方向键旋转，加减键缩放，Escape 退出专注模式或返回世界视图，国家列表可直接选择。');
  var host=document.getElementById('universe');if(!host)throw new Error('Missing universe host');host.appendChild(canvas);
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(38,innerWidth/innerHeight,.05,220);
  camera.position.set(0,0,5);
  controls=new THREE.OrbitControls(camera,canvas);
  controls.enableDamping=!reduce;controls.dampingFactor=.065;controls.enablePan=false;controls.rotateSpeed=.5;controls.zoomSpeed=.82;
  controls.minDistance=MOBILE_VIEW?2.4:1.95;controls.maxDistance=MOBILE_VIEW?12:5.6;controls.minPolarAngle=.12;controls.maxPolarAngle=Math.PI-.12;controls.autoRotate=false;
  _v1=new THREE.Vector3();_v2=new THREE.Vector3();_v3=new THREE.Vector3();_v4=new THREE.Vector3();
  COL_WORLD=new THREE.Color(0xEEF6FF);COL_HOVER=new THREE.Color(0xF3F6F8);COL_RELATED=new THREE.Color(0xE8B34B);
  var maxAniso=Math.min(16,renderer.capabilities.getMaxAnisotropy());
  function configureTexture(t,srgb,aniso){if(srgb)t.encoding=THREE.sRGBEncoding;t.anisotropy=typeof aniso==='number'?Math.min(aniso,maxAniso):maxAniso;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;return t}
  function texture(name,srgb,aniso){return configureTexture(loader.load(texBase+name),srgb,aniso)}
  manager=new THREE.LoadingManager();loader=new THREE.TextureLoader(manager);
  var assetFailed=false;
  manager.onLoad=function(){if(!sceneStarted)startScene()};
  manager.onError=function(url){assetFailed=true;sceneFailed=true;var status=$('#gesture-hint');if(status){status.textContent='部分地表素材未能加载，仍可拖动并阅读';status.classList.remove('is-hidden')}if(!sceneStarted)setTimeout(startScene,160)};

  // 高光遮罩固定用 1K：海岸边缘更柔，湖泊河流不会在大陆内部闪出小亮点，桌面端还省下 2K 高光图的下载
  var day=texture('earth-day-'+tier+'.jpg',true),night=texture('earth-night-'+tier+'.jpg',true),normal=texture('earth-normal-'+tier+'.jpg'),specular=texture('earth-specular-1k.jpg'),clouds=texture('earth-clouds-'+tier+'.jpg'),galaxyTex=texture('galaxy-'+tier+'.jpg',true,2);
  // 夜灯柔光：2K/4K 档直接采 1K 夜图（天然低频，1 次采样替代 4 次模糊采样）；1K 档沿用原来的 4 次采样
  var nightGlow=lite?night:texture('earth-night-1k.jpg');
  var nightSoftGLSL=lite?'(texture2D(nightMap,vUv+vec2(0.0007,0.0)).rgb+texture2D(nightMap,vUv-vec2(0.0007,0.0)).rgb+texture2D(nightMap,vUv+vec2(0.0,0.0007)).rgb+texture2D(nightMap,vUv-vec2(0.0,0.0007)).rgb)*0.25':'texture2D(nightGlowMap,vUv).rgb';
  scheduleUpgrade=(lite||reduce||assetFailed)?null:function(){
    if(assetFailed||!earth||!earth.material)return;
    // 低内存设备或看门狗已经降过档/锁定时不再升级 4K
    if(typeof navigator.deviceMemory==='number'&&navigator.deviceMemory<8)return;
    if(perf.down||perf.lock||perf.cap<perf.initCap)return;
    var up=new THREE.TextureLoader();
    function upgrade(name,srgb,apply){up.load(texBase+name,function(t){if(!sceneAvailable||assetFailed)return;configureTexture(t,srgb);apply(t);resetPerfWindow(performance.now())})}
    upgrade('earth-day-4k.jpg',true,function(t){if(earth.material.uniforms.dayMap){earth.material.uniforms.dayMap.value=t}});
    upgrade('earth-night-4k.jpg',true,function(t){if(earth.material.uniforms.nightMap){earth.material.uniforms.nightMap.value=t}});
  };

  var date=new Date(SNAPSHOT);if(isNaN(date.getTime()))date=new Date();
  var hours=date.getUTCHours()+date.getUTCMinutes()/60,sunLon=180-hours*15,dayOfYear=Math.floor((date-new Date(Date.UTC(date.getUTCFullYear(),0,0)))/86400000),decl=-23.44*Math.cos((Math.PI*2/365)*(dayOfYear+10));
  sunDirection=latLon(sunLon,decl,5).normalize();

  var earthVert=`
    varying vec2 vUv;varying vec3 vNormalW;varying vec3 vPosW;
    void main(){vUv=uv;vNormalW=normalize(mat3(modelMatrix)*normal);vec4 wp=modelMatrix*vec4(position,1.0);vPosW=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}
  `;
  var earthFrag=`
    uniform sampler2D dayMap;uniform sampler2D nightMap;uniform sampler2D nightGlowMap;uniform sampler2D normalMap;uniform sampler2D specMap;uniform sampler2D cloudMap;uniform vec3 sunDir;
    uniform float nightBoost;uniform float normalStrength;uniform float glintGain;uniform float cloudShift;
    varying vec2 vUv;varying vec3 vNormalW;varying vec3 vPosW;
    vec3 toLinear(vec3 c){return pow(c,vec3(2.2));}
    vec3 toSrgb(vec3 c){return pow(c,vec3(1.0/2.2));}
    vec3 aces(vec3 x){const float a=2.51;const float b=0.03;const float c=2.43;const float d=0.59;const float e=0.14;return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0);}
    void main(){
      vec3 N=normalize(vNormalW);vec3 V=normalize(cameraPosition-vPosW);
      float ndv=max(dot(N,V),0.0);float ndl=dot(N,sunDir);
      vec3 up=abs(N.y)<0.999?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0);
      vec3 T=normalize(cross(up,N));vec3 B=normalize(cross(N,T));
      // Solar System Scope 法线贴图是 DirectX 约定（绿通道正方向朝南/图片下方），而这里 T=东、B=北 的切空间按 OpenGL 约定，翻转 y 才是正确的阳坡受光
      vec3 nt=texture2D(normalMap,vUv).rgb*2.0-1.0;nt.y=-nt.y;nt.xy*=normalStrength;nt=normalize(nt);
      vec3 Nn=normalize(T*nt.x+B*nt.y+N*nt.z);
      float day=smoothstep(-0.14,0.2,ndl);
      float diffuse=max(dot(Nn,sunDir),0.0);
      vec3 albedo=toLinear(texture2D(dayMap,vUv).rgb);
      vec3 night=toLinear(texture2D(nightMap,vUv).rgb);
      vec3 nightSoft=${nightSoftGLSL};
      vec3 sh=sunDir-N*ndl;
      float cosLat=max(sqrt(max(1.0-N.y*N.y,0.0)),0.25);
      vec2 sunVec=vec2(dot(sh,T)/cosLat,dot(sh,B)*2.0);
      // 云层并入地球着色器：云层正向自转 θ 时贴图特征出现在地球 UV 的 u+θ/2π 处，
      // 所以这里按 -cloudShift 取样，再按 0.006 壳高补一点切向视差；省掉独立云层网格的整球绘制与混合填充
      float prlx=min(0.006/max(ndv,0.08),0.025);
      vec2 cloudUv=vUv-vec2(cloudShift,0.0)+vec2(dot(V,T)/cosLat,dot(V,B)*2.0)*(prlx*0.15915494);
      float cloudC=texture2D(cloudMap,cloudUv).r;
      // 朝太阳方向再采一次：那边更厚说明这里在云团的背光侧，更薄说明是迎光边缘
      float c2=texture2D(cloudMap,cloudUv+sunVec*0.0016).r;
      float relief=clamp((cloudC-c2)*2.4,-0.3,0.3);
      float cloudA=smoothstep(0.06,0.62,cloudC)*0.9;
      // 云影：朝太阳方向偏移采样，强度跟着白昼走
      float cloudShadow=1.0-smoothstep(0.12,0.72,texture2D(cloudMap,cloudUv+sunVec*0.0022).r)*0.30*day;
      vec3 lights=(pow(night,vec3(1.08))*vec3(1.0,0.84,0.62)*nightBoost+pow(nightSoft,vec3(1.2))*vec3(0.72,0.78,0.9)*nightBoost*0.24)*(1.0-day);
      // 云层显式遮挡夜灯（比单纯按透明度混合更彻底）
      lights*=1.0-cloudA*0.92;
      vec3 lit=albedo*(0.035+diffuse*1.13)*cloudShadow;
      lit+=albedo*vec3(0.018,0.027,0.045);
      vec3 color=lit*day+lights+albedo*vec3(0.055,0.07,0.095)*(1.0-day);
      // 海面太阳耀斑：Cox–Munk 坡度分布（σ²≈0.03，约 5 m/s 风速）乘 Schlick 菲涅尔；用几何法线，海面不做法线扰动。
      // glintGain≈E/π·1/(πσ²)·(1/4) 的倒数关系：与漫反射同一套曝光（漫反射用 albedo·diffuse·1.13，即 E/π=1.13）
      vec3 hv=sunDir+V;vec3 Hm=hv*inversesqrt(max(dot(hv,hv),1e-8));
      float cosB=max(dot(N,Hm),1e-3);
      float tan2=(1.0-cosB*cosB)/(cosB*cosB);
      float fres=0.02+0.98*pow(1.0-clamp(dot(Hm,V),0.0,1.0),5.0);
      float glint=exp(-tan2/0.03)*fres/(4.0*max(ndv,0.08)*cosB*cosB*cosB*cosB);
      // 冰面（高反照率）不反光
      float specMask=texture2D(specMap,vUv).r*(1.0-smoothstep(0.35,0.7,dot(albedo,vec3(0.299,0.587,0.114))));
      vec3 sunTint=mix(vec3(1.0,0.62,0.36),vec3(1.0,0.96,0.88),smoothstep(0.0,0.3,ndl));
      // 厚云显式遮住耀斑
      color+=sunTint*min(glint,12.0)*specMask*glintGain*day*(1.0-cloudA*0.95);
      // 海面掠射角的天光反射：Schlick 菲涅尔在视角变平时迅速增大，让靠边的白天海面泛出天光蓝（只作用海面、云层遮挡）
      float skyFres=pow(1.0-ndv,5.0);
      color+=vec3(0.30,0.48,0.80)*skyFres*specMask*day*(0.45+0.55*smoothstep(-0.45,0.45,ndl))*(1.0-cloudA)*0.38;
      // 内层大气：贴着地表边缘的一圈薄雾，向阳侧更亮
      float rim=pow(1.0-ndv,4.0);
      float rimLight=smoothstep(-0.45,0.45,ndl);
      color+=vec3(0.14,0.32,0.70)*rim*rimLight*0.5;
      float twilight=smoothstep(-0.22,0.08,ndl)*(1.0-smoothstep(0.05,0.5,ndl));
      color+=vec3(0.72,0.28,0.08)*twilight*0.08;
      color=aces(color*1.12);
      vec3 earthSrgb=toSrgb(color);
      // 云在色调映射之后的显示空间里叠加（与原透明云层在帧缓冲里的混合一致）
      float cLight=smoothstep(-0.22,0.30,ndl);
      vec3 cDayCol=mix(vec3(1.0,0.68,0.50),vec3(0.86,0.91,1.0),smoothstep(-0.04,0.3,ndl));
      vec3 cloudCol=mix(vec3(0.022,0.038,0.065),cDayCol*(1.0+relief),cLight);
      gl_FragColor=vec4(mix(earthSrgb,cloudCol,cloudA),1.0);
    }
  `;
  earth=new THREE.Mesh(new THREE.SphereGeometry(1,lowPower?128:192,lowPower?96:128),new THREE.ShaderMaterial({uniforms:{dayMap:{value:day},nightMap:{value:night},nightGlowMap:{value:nightGlow},normalMap:{value:normal},specMap:{value:specular},cloudMap:{value:clouds},sunDir:{value:sunDirection},nightBoost:{value:1.25},normalStrength:{value:5.0},glintGain:{value:9.4},cloudShift:{value:0}},vertexShader:earthVert,fragmentShader:earthFrag}));
  scene.add(earth);

  var atmoVert=`
    varying vec3 vN;varying vec3 vP;
    void main(){vN=normalize(mat3(modelMatrix)*normal);vec4 wp=modelMatrix*vec4(position,1.0);vP=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}
  `;
  // 外层大气：只留一个背面壳。亮度按视线与法线夹角衰减——贴着地表边缘最亮，到壳的外轮廓正好为 0，
  // 不再出现"两层细环 + 外沿硬切"。shellEdge 是视线刚好擦过地表时 -dot(N,V) 的值。
  var atmoFrag=`
    uniform vec3 sunDir;uniform float strength;uniform float shellEdge;
    varying vec3 vN;varying vec3 vP;
    void main(){
      vec3 N=normalize(vN);vec3 V=normalize(cameraPosition-vP);
      float t=clamp(-dot(N,V)/shellEdge,0.0,1.0);
      float glow=pow(t,2.6);
      float sun=smoothstep(-0.45,0.55,dot(N,sunDir));
      vec3 col=mix(vec3(0.07,0.16,0.42),vec3(0.34,0.61,1.0),sun);
      gl_FragColor=vec4(col*glow*(0.13+sun*1.15)*strength,1.0);
    }
  `;
  function makeAtmosphere(radius,strength){return new THREE.Mesh(new THREE.SphereGeometry(radius,lowPower?64:96,lowPower?48:64),new THREE.ShaderMaterial({uniforms:{sunDir:{value:sunDirection},strength:{value:strength},shellEdge:{value:Math.sqrt(1-1/(radius*radius))}},vertexShader:atmoVert,fragmentShader:atmoFrag,side:THREE.BackSide,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false}))}
  atmosphereGlow=makeAtmosphere(1.11,.5);atmosphereGlow.renderOrder=3;scene.add(atmosphereGlow);

  galaxy=new THREE.Mesh(new THREE.SphereGeometry(80,64,32),new THREE.MeshBasicMaterial({map:galaxyTex,color:0x1f2733,side:THREE.BackSide,depthWrite:false,toneMapped:false}));
  // 星系球在地球之后画：深度测试挡掉被地球覆盖的像素，不再先铺满全屏再被地球盖住
  galaxy.renderOrder=1;scene.add(galaxy);

  var starGeo=new THREE.BufferGeometry(),starPositions=[];
  for(var i=0;i<(lowPower?120:220);i++){var z=Math.random()*2-1,angle=Math.random()*Math.PI*2,radial=Math.sqrt(1-z*z),v=new THREE.Vector3(radial*Math.cos(angle),z,radial*Math.sin(angle)).multiplyScalar(25+Math.random()*36);starPositions.push(v.x,v.y,v.z)}
  starGeo.setAttribute('position',new THREE.Float32BufferAttribute(starPositions,3));
  starMat=new THREE.PointsMaterial({map:starTexture(),color:0x9fc2ff,size:.12,transparent:true,opacity:.28,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,sizeAttenuation:true});
  stars=new THREE.Points(starGeo,starMat);stars.renderOrder=-1;scene.add(stars);

  var borderPositions=[];
  (ARCS.arcs||[]).forEach(function(arc){
    for(var i=0;i+3<arc.length;i+=2){
      if(Math.abs(arc[i+2]-arc[i])>120)continue;
      var a=latLon(arc[i],arc[i+1],1.003),b=latLon(arc[i+2],arc[i+3],1.003);
      borderPositions.push(a.x,a.y,a.z,b.x,b.y,b.z);
    }
  });
  if(borderPositions.length){
    var borderGeo=new THREE.BufferGeometry();borderGeo.setAttribute('position',new THREE.Float32BufferAttribute(borderPositions,3));
    borderMat=new THREE.LineBasicMaterial({color:0xbfd9ff,transparent:true,opacity:0,depthWrite:false,toneMapped:false});
    borderLines=new THREE.LineSegments(borderGeo,borderMat);borderLines.renderOrder=1;scene.add(borderLines);
  }

  var ringMap=ringTexture(),haloMap=haloTexture();rippleMap=rippleTexture();
  var markerGeo=new THREE.SphereGeometry(.008,12,12);
  POINTS_DATA.forEach(function(p){
    p.v=latLon(p.lon,p.lat,1.009);
    p.accentColor=new THREE.Color((REGIONS[p.code]||[])[1]||'#8FC7FF');
    p._hover=0;p._spin=0;p._spinAt=0;
    var material=new THREE.MeshBasicMaterial({color:0xeef6ff,toneMapped:false});
    var marker=new THREE.Mesh(markerGeo,material);marker.position.copy(p.v);marker.userData={code:p.code};scene.add(marker);
    var ring=new THREE.Sprite(new THREE.SpriteMaterial({map:ringMap,color:0x8fc7ff,transparent:true,opacity:.95,depthWrite:false,blending:THREE.NormalBlending,toneMapped:false}));ring.position.copy(p.v);ring.visible=false;ring.renderOrder=7;scene.add(ring);
    var halo=new THREE.Sprite(new THREE.SpriteMaterial({map:haloMap,color:0x8fc7ff,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));halo.position.copy(p.v);halo.visible=false;halo.renderOrder=6;scene.add(halo);
    p.marker=marker;p.ring=ring;p.halo=halo;
  });

  arcGroup=new THREE.Group();scene.add(arcGroup);
  initArcSystem();
  territoryGroup=new THREE.Group();scene.add(territoryGroup);

  controls.addEventListener('start',function(){markInteraction();if(playback.active)pausePlayback(true);if(cameraTween)cameraTween=null;clearHover();hideHint()});
  controls.addEventListener('change',function(){if(!cameraTween)updateLabels()});
  canvas.addEventListener('pointerdown',function(event){
    if(event.pointerType==='mouse'&&event.button!==0)return;
    markInteraction();hideHint();if(cameraTween)cameraTween=null;
    lastPointer={x:event.clientX,y:event.clientY,moved:0};
    clearHover();canvas.style.cursor='grabbing';
    try{canvas.focus({preventScroll:true})}catch(_){canvas.focus()}
  });
  canvas.addEventListener('pointermove',function(event){
    lastPointer.moved+=Math.abs(event.clientX-lastPointer.x)+Math.abs(event.clientY-lastPointer.y);lastPointer.x=event.clientX;lastPointer.y=event.clientY;
    if(event.buttons||event.pointerType==='touch'){canvas.style.cursor=event.buttons?'grabbing':'grab';return}
    var hit=hitTest(event);
    if(hovered!==hit){hovered=hit;updateMarkers(performance.now());updateHoverLabel(hit)}
    canvas.style.cursor=hit?'pointer':'grab';
  });
  canvas.addEventListener('pointerup',function(event){
    if(lastPointer.moved<=7){var hit=hitTest(event);if(hit)selectCountry(hit.code,true)}
    canvas.style.cursor=hitTest(event)?'pointer':'grab';
  });
  canvas.addEventListener('pointerleave',clearHover);
  canvas.addEventListener('wheel',function(){markInteraction();if(playback.active)pausePlayback(true);clearHover();hideHint()},{passive:true});
  canvas.addEventListener('dblclick',function(event){if(!hitTest(event))worldView()});
  canvas.addEventListener('keydown',function(event){
    var handled=true,spherical=new THREE.Spherical().setFromVector3(camera.position);
    if(event.key==='ArrowLeft')spherical.theta-=.1;
    else if(event.key==='ArrowRight')spherical.theta+=.1;
    else if(event.key==='ArrowUp')spherical.phi=Math.max(.12,spherical.phi-.08);
    else if(event.key==='ArrowDown')spherical.phi=Math.min(Math.PI-.12,spherical.phi+.08);
    else if(event.key==='+'||event.key==='=')spherical.radius=Math.max(controls.minDistance,spherical.radius*.9);
    else if(event.key==='-')spherical.radius=Math.min(controls.maxDistance,spherical.radius*1.1);
    else handled=false;
    if(handled){event.preventDefault();markInteraction();cameraTween=null;camera.position.setFromSpherical(spherical);camera.lookAt(0,0,0);controls.update()}
  });

  sceneAvailable=true;hasGeo=true;if(globeToggle)globeToggle.hidden=false;
  setTimeout(function(){if(sceneAvailable&&!sceneStarted)startScene()},8000);
}

function hitTest(event){
  if(!renderer||!camera||summaryActive())return null;
  var rect=renderer.domElement.getBoundingClientRect();
  var px=event.clientX-rect.left,py=event.clientY-rect.top;
  var radius=MOBILE_VIEW?26:18,best=null,bestD=radius*radius;
  for(var i=0;i<POINTS_DATA.length;i++){
    var p=POINTS_DATA[i];
    if(!p.marker||!p.v||!p.marker.visible)continue;
    if(!front(p))continue;
    _v4.copy(p.v).project(camera);
    if(_v4.z<-1||_v4.z>1)continue;
    var x=(_v4.x*.5+.5)*rect.width,y=(-_v4.y*.5+.5)*rect.height;
    var dx=x-px,dy=y-py,d=dx*dx+dy*dy;
    if(d<bestD){bestD=d;best=p}
  }
  return best;
}

function startScene(){
  if(sceneStarted||!sceneAvailable||!scene||!camera||!renderer)return;
  sceneStarted=true;lastInteraction=performance.now();eventShotCache={};
  var p=activeCode?point(activeCode):null;
  var dir;
  if(p)dir=p.v.clone().normalize();
  else{
    var sum=new THREE.Vector3();
    POINTS_DATA.forEach(function(pt){if(pt.v&&pt.marker)sum.add(pt.v.clone().normalize())});
    dir=sum.lengthSq()>.0001?sum.normalize():new THREE.Vector3(0,0,1);
  }
  camera.position.copy(dir.multiplyScalar(5.2));camera.lookAt(0,0,0);controls.update();
  body.classList.add('is-ready');
  var intro=$('#intro');if(reduce){if(intro)intro.remove()}else setTimeout(function(){if(intro)intro.remove()},1000);
  setTimeout(hideHint,12000);
  if(scheduleUpgrade)setTimeout(scheduleUpgrade,2500);
  setTimeout(loadLandMask,350);
  animate(performance.now());
  if(body.classList.contains('is-zoomed')&&activeCode)flyTo(activeCode,false);
  else if(playback.active&&pinnedEvent)frameEvent(pinnedEvent,0);
  else if(activeCode)flyTo(activeCode,true);
  else flyTo(null,true);
}

function failScene(message){
  sceneAvailable=false;sceneFailed=true;
  body.classList.add('is-no-webgl','is-ready');
  if(hint){hint.textContent=message;hint.classList.remove('is-hidden')}
  if(globeToggle)globeToggle.hidden=true;
  var intro=$('#intro');if(intro)setTimeout(function(){intro.remove()},1000);
}

function onResize(){
  clearHover();
  var wasMobile=MOBILE_VIEW;
  MOBILE_VIEW=window.innerWidth<=760;
  worldDistance=MOBILE_VIEW?6.9:3.4;countryDistance=MOBILE_VIEW?6.6:2.42;
  if(controls){controls.minDistance=MOBILE_VIEW?2.4:1.95;controls.maxDistance=MOBILE_VIEW?12:5.6;}
  if(wasMobile!==MOBILE_VIEW&&sceneStarted&&sceneAvailable&&camera&&controls&&!summaryActive()){
    if(body.classList.contains('is-zoomed')&&activeCode)flyTo(activeCode,false);
    else if(!playback.active)flyTo(null,true);
  }
  if(sceneAvailable&&renderer&&camera){
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,perf.cap||(window.innerWidth<=760?1.5:2)));renderer.setSize(innerWidth,innerHeight);
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  }
  if(summaryActive()){summaryState.mapKey='';summaryLayout();bakeFlatMap();}
  moveNavCursor();measureUi();eventShotCache={};
  if(pinnedEvent&&eventView)frameEvent(eventView.id,eventView.index);
}

function resetPerfWindow(now){
  perf.frames=0;perf.accum=0;perf.strikes=0;perf.coolUntil=(now||performance.now())+900;
}
function applyPerfCap(cap){
  perf.cap=cap;
  if(renderer){renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,cap));renderer.setSize(innerWidth,innerHeight)}
}
function perfSample(now,dt,rawDt){
  if(!renderer||reduce)return;
  if(now<perf.coolUntil){perf.frames=0;perf.accum=0;return}
  if(rawDt>.12){perf.frames=0;perf.accum=0;return}
  perf.frames++;perf.accum+=dt;
  if(perf.accum<1.0&&perf.frames<90)return;
  var avg=perf.accum*1000/perf.frames;perf.frames=0;perf.accum=0;
  if(perf.pending){
    var p=perf.pending;
    if(avg<p.prevAvg*0.92){
      // 降档有效，保留；继续观察，仍慢的话下一个观察窗再降一档
      perf.pending=null;perf.down=perf.cap<perf.initCap-0.001;perf.strikes=0;
      perf.frames=0;perf.accum=0;perf.coolUntil=now+400;
    }else{
      // 降档没有明显改善（例如设备本身限在 30fps）：还原画质并锁定，不再反复降档
      applyPerfCap(p.prevCap);perf.down=perf.cap<perf.initCap-0.001;perf.lock=true;perf.pending=null;perf.strikes=0;
      perf.frames=0;perf.accum=0;perf.coolUntil=now+1500;
    }
    return;
  }
  if(perf.lock)return;
  if(avg>20.5){
    perf.strikes++;
    if(perf.strikes>=2){
      var steps=[2,1.5,1.25,1.0],next=null;
      for(var i=0;i<steps.length;i++){if(steps[i]<perf.cap-0.001){next=steps[i];break}}
      if(next===null){perf.lock=true;perf.strikes=0;return}
      var dpr=window.devicePixelRatio||1;
      if(Math.min(dpr,next)>=Math.min(dpr,perf.cap)-0.001){perf.lock=true;perf.strikes=0;return}
      perf.pending={prevCap:perf.cap,prevAvg:avg};
      applyPerfCap(next);
      perf.strikes=0;perf.frames=0;perf.accum=0;perf.coolUntil=now+600;
    }
  }else perf.strikes=0;
}
function animate(now){
  requestAnimationFrame(animate);
  if(document.hidden){lastNow=now;frameDue=0;return}
  // 120Hz 等高分屏按 60fps 步进：还没到下一帧时刻就直接等下一轮 rAF
  if(frameDue&&now<frameDue-2.5)return;
  if(!frameDue||now-frameDue>FRAME_INTERVAL*3)frameDue=now+FRAME_INTERVAL;else frameDue+=FRAME_INTERVAL;
  var rawDt=lastNow?(now-lastNow)/1000:0;
  var dt=Math.min(.05,rawDt);lastNow=now;
  var near=camera.position.length()<2.65;
  controls.autoRotate=!reduce&&!cameraTween&&!body.classList.contains('is-zoomed')&&!summaryActive()&&!near&&!hovered&&!activeEvent&&(now-lastInteraction>3200);
  controls.autoRotateSpeed=.28;
  controls.update();
  updateTerritory();
  if(territoryGroup)territoryGroup.visible=!summaryActive()&&!!activeCode;
  if(cameraTween){
    var ct=cameraTween,t=Math.min(1,(now-ct.start)/ct.duration),e=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    var q=new THREE.Quaternion().slerp(ct.rotation,e);
    var dir=ct.startDir.clone().applyQuaternion(q);
    var lift=ct.world?Math.min(.55,.2+ct.angle*.14):(ct.startZoomed?.3:.1);
    var endDist=ct.endDist||(ct.world?worldDistance:countryDistance);
    var dist=ct.startDist+(endDist-ct.startDist)*e+Math.sin(Math.PI*e)*lift;
    camera.position.copy(dir.multiplyScalar(dist));camera.lookAt(0,0,0);
    if(t>=1){cameraTween=null;controls.update()}
  }
  if(camera){
    if(Math.abs(viewOffsetX-viewOffsetTargetX)>.15){viewOffsetX+=(viewOffsetTargetX-viewOffsetX)*(reduce?1:.14);if(Math.abs(viewOffsetX-viewOffsetTargetX)<.15)viewOffsetX=viewOffsetTargetX}else viewOffsetX=viewOffsetTargetX;
    if(Math.abs(viewOffsetY-viewOffsetTargetY)>.15){viewOffsetY+=(viewOffsetTargetY-viewOffsetY)*(reduce?1:.14);if(Math.abs(viewOffsetY-viewOffsetTargetY)<.15)viewOffsetY=viewOffsetTargetY}else viewOffsetY=viewOffsetTargetY;
    if(Math.abs(viewOffsetX)>.01||Math.abs(viewOffsetY)>.01){
      camera.setViewOffset(innerWidth,innerHeight,viewOffsetX,viewOffsetY,innerWidth,innerHeight);viewApplied=true;
    }else if(viewApplied){
      camera.clearViewOffset();viewApplied=false;
    }
  }
  var distNow=camera.position.length();
  if(!reduce){
    // 云层已经并入地球着色器：直接推进自转偏移 uniform
    if(earth&&earth.material&&earth.material.uniforms.cloudShift){
      var csu=earth.material.uniforms.cloudShift;
      csu.value=(csu.value+dt*.005/(Math.PI*2))%1;
    }
    if(galaxy)galaxy.rotation.y+=dt*.0015;
    if(stars)stars.rotation.y+=dt*.001;
    if(starMat)starMat.opacity=.27+.02*Math.sin(now/2600);
  }
  if(playback.active){
    if(!playback.paused&&!reduce&&now>=playback.nextAt){
      if(playback.index<playback.stops.length-1)enterPlaybackChapter(playback.index+1);
      else stopPlayback(false);
    }
    if(playbackChapters&&playbackChapters.children[playback.index]){
      var chapter=playbackChapters.children[playback.index],bar=chapter.querySelector('i');
      if(bar){var progress=playback.paused?Math.max(0,Math.min(1,1-playback.remaining/playback.duration)):Math.max(0,Math.min(1,1-(playback.nextAt-now)/playback.duration));bar.style.transform='scaleX('+progress+')'}
    }
  }
  if(borderMat){var bf=1-smoothstep(2.05,2.9,distNow);borderMat.opacity=bf*.55;borderLines.visible=bf>.002}
  updateMarkers(now);updateArcs(now);updateRipples(now);updateLabels();
  if(summaryActive()||summaryState.progress>0)updateSummary(now,dt);
  // 摘要平面图完全盖住地球时不再绘制 WebGL 画布；关闭摘要时进度一降到未完全遮盖就自动恢复渲染
  if(summaryState.covered){perf.frames=0;perf.accum=0;return}
  renderer.render(scene,camera);
  perfSample(now,dt,rawDt);
}


/* ─────────────── 摘要侧栏 + 3D 地球推近换面 ─────────────── */
function summaryActive(){return summaryState.open||summaryState.progress>0;}
function smooth01(t){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);}
function easeInOut(t){t=Math.max(0,Math.min(1,t));return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;}
function easeInOutQuart(t){t=Math.max(0,Math.min(1,t));return t<.5?8*t*t*t*t:1-Math.pow(-2*t+2,4)/2;}
function hashed(x,y){var n=Math.sin(x*12.9898+y*78.233)*43758.5453;return n-Math.floor(n);}
function hexRgb(hex){var h=(hex||'#8FC7FF').replace('#','');return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
function summaryFocal(){var w=window.innerWidth,h=window.innerHeight;if(w<=760)return{x:w*.5,y:h*.235};return{x:w*.30,y:h*.47};}
function summaryCenter(code,place){
  var pt=point(code)||{lon:0,lat:0};
  if(place&&typeof place.lon==='number'&&typeof place.lat==='number'&&!isNaN(place.lon)&&!isNaN(place.lat))return {lon:place.lon,lat:place.lat};
  return {lon:pt.lon,lat:pt.lat};
}
function summaryMapKey(code,place){
  var c=summaryCenter(code,place);
  return code+'|'+Math.round(c.lon*20)+','+Math.round(c.lat*20)+'|'+window.innerWidth+'|'+window.innerHeight+'|'+(window.devicePixelRatio||1);
}
function summaryLayout(codeOverride,placeOverride){
  var w=window.innerWidth,h=window.innerHeight,f=summaryFocal(),code=codeOverride||summaryState.code;
  var c=summaryCenter(code,placeOverride||summaryState.place);
  summaryState.centerLon=c.lon;summaryState.centerLat=c.lat;
  summaryState.focalX=f.x;summaryState.focalY=f.y;
  var fpx=(h/2)/Math.tan((camera&&camera.fov?camera.fov:38)*Math.PI/360);
  var ppd;
  if(w<=760)ppd=w*.62/(MOBILE_SPAN[code]||26);
  else ppd=(fpx*Math.PI/180/1.05)*(DESKTOP_FIT[code]||1);
  summaryState.pxPerDeg=Math.max(2.5,ppd);
  summaryState.pushedDist=1+(fpx*Math.PI/180)/summaryState.pxPerDeg;
}
function createSummaryDom(){
  if(summaryInited)return;summaryInited=true;
  flatRoot=document.createElement('div');flatRoot.id='flatmap';flatRoot.setAttribute('aria-hidden','true');
  flatSharp=document.createElement('canvas');flatSharp.id='flatmap-sharp';
  flatSoft=document.createElement('canvas');flatSoft.id='flatmap-soft';
  flatRoot.appendChild(flatSharp);flatRoot.appendChild(flatSoft);
  var grain=document.getElementById('grain');
  if(grain&&grain.parentNode)grain.parentNode.insertBefore(flatRoot,grain.nextSibling);else document.body.appendChild(flatRoot);
  focusEl=document.createElement('div');focusEl.className='map-focus';focusEl.id='map-focus';focusEl.setAttribute('aria-hidden','true');
  focusEl.innerHTML='<i class="map-focus-halo"></i><i class="map-focus-ring"></i><i class="map-focus-ring is-late"></i><i class="map-focus-core"></i><span class="map-focus-label"></span>';
  document.body.appendChild(focusEl);
  summaryEdgeEl=document.createElement('div');summaryEdgeEl.className='summary-edge';summaryEdgeEl.setAttribute('aria-hidden','true');document.body.appendChild(summaryEdgeEl);
  createCountryIntroDom();
}
function createCountryIntroDom(){
  if(countryIntroEl)return;
  countryIntroEl=document.createElement('aside');countryIntroEl.className='country-intro';countryIntroEl.id='country-intro';countryIntroEl.setAttribute('aria-hidden','true');
  countryIntroEl.innerHTML='<button class="country-intro-close" id="country-intro-close" type="button" aria-label="关闭国家简介">×</button>'+
    '<span class="country-intro-kicker">专注地球 · 国家简介</span>'+
    '<div class="country-intro-head"><h2 id="country-intro-name"></h2><span id="country-intro-code"></span></div>'+
    '<p class="country-intro-meta" id="country-intro-meta"></p>'+
    '<p class="country-intro-text" id="country-intro-text"></p>'+
    '<p class="country-intro-focus" id="country-intro-focus"></p>'+
    '<div class="country-intro-foot"><span class="country-intro-count" id="country-intro-count"></span><button class="country-intro-enter" id="country-intro-enter" type="button">阅读本国头条 <span aria-hidden="true">→</span></button></div>';
  document.body.appendChild(countryIntroEl);
  countryIntroEl.querySelector('#country-intro-close').addEventListener('click',function(){hideCountryIntro();});
  countryIntroEl.querySelector('#country-intro-enter').addEventListener('click',function(){hideCountryIntro();if(body.classList.contains('is-globe-mode'))toggleGlobeMode();});
}
function showCountryIntro(code){
  var p=point(code);if(!p||!countryIntroEl)return;
  var reg=(REGIONS[code]||[])[0]||'others';
  $('#country-intro-name').textContent=p.name;
  $('#country-intro-code').textContent=code;
  $('#country-intro-meta').textContent=(REGION_ZH[reg]||'')+' · '+Math.abs(p.lat).toFixed(0)+'°'+(p.lat>=0?'N':'S')+'　'+Math.abs(p.lon).toFixed(0)+'°'+(p.lon>=0?'E':'W');
  $('#country-intro-text').textContent=COUNTRY_INTRO[code]||'';
  var focusEl=document.getElementById('country-intro-focus');
  if(focusEl){
    var art=document.querySelector('.country[data-code="'+code+'"] .headline');
    var tr=art&&art.querySelector('.translation');
    var title=art&&art.querySelector('.headline-title');
    var focusText=tr?tr.textContent.trim():(title?title.textContent.trim():'');
    focusEl.textContent=focusText?('本期聚焦 · '+focusText):'';
    focusEl.hidden=!focusText;
  }
  var n=COUNTS[code]||0;
  $('#country-intro-count').textContent='本期收录 '+(n||3)+' 条头条样本';
  countryIntroEl.classList.add('is-open');countryIntroEl.setAttribute('aria-hidden','false');
  body.classList.add('has-intro');
}
function hideCountryIntro(){
  if(!countryIntroEl)return;
  countryIntroEl.classList.remove('is-open');countryIntroEl.setAttribute('aria-hidden','true');
  body.classList.remove('has-intro');
}
function texLum(img,w,h){
  var c=document.createElement('canvas');c.width=w;c.height=h;var x=c.getContext('2d');x.drawImage(img,0,0,w,h);
  var d=x.getImageData(0,0,w,h).data,out=new Uint8Array(w*h);
  for(var i=0,j=0;j<out.length;i+=4,j++)out[j]=(d[i]*.299+d[i+1]*.587+d[i+2]*.114)|0;
  return out;
}
function loadLandMask(cb){
  var fn=typeof cb==='function'?cb:null;
  if(summaryState.landData){if(fn)fn();return;}
  if(fn)summaryState.landCbs.push(fn);
  if(summaryState.landLoading)return;
  summaryState.landLoading=true;
  var base=(typeof IMMERSIVE_ASSET_BASE!=='undefined'&&IMMERSIVE_ASSET_BASE)?IMMERSIVE_ASSET_BASE:'assets/immersive/';
  var names=['earth-specular-1k.jpg','earth-day-1k.jpg','earth-night-1k.jpg'],imgs=[],done=0;
  function finish(){
    summaryState.landLoading=false;
    var cbs=summaryState.landCbs;summaryState.landCbs=[];
    cbs.forEach(function(fn){try{fn()}catch(err){console.error(err)}});
  }
  names.forEach(function(name,idx){
    var img=new Image();
    img.onload=function(){
      imgs[idx]=img;done++;
      if(done<names.length)return;
      try{
        var spec=imgs[0],c=document.createElement('canvas');c.width=1024;c.height=512;var x=c.getContext('2d');x.drawImage(spec,0,0,1024,512);
        var md=x.getImageData(0,0,1024,512).data;
        var lum=new Float32Array(1024*512);
        for(var i=0,j=0;i<md.length;i+=4,j++)lum[j]=md[i]*.299+md[i+1]*.587+md[i+2]*.114;
        // 3x3 平滑后的海陆查找表
        var land=new Uint8Array(1024*512);
        for(var yy=0;yy<512;yy++)for(var xx=0;xx<1024;xx++){
          var s=0,n=0;
          for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){
            var X=xx+dx,Y=yy+dy;if(X<0||X>1023||Y<0||Y>511)continue;
            s+=lum[Y*1024+X];n++;
          }
          land[yy*1024+xx]=s/n<125?1:0;
        }
        summaryState.landData=land;
        // 陆地淡底色（柔化）
        var tc=document.createElement('canvas');tc.width=1024;tc.height=512;var tctx=tc.getContext('2d');
        var out=tctx.createImageData(1024,512);
        for(var k=0;k<land.length;k++){if(land[k]){var o=k*4;out.data[o]=150;out.data[o+1]=190;out.data[o+2]=240;out.data[o+3]=255;}}
        tctx.putImageData(out,0,0);
        var soft=document.createElement('canvas');soft.width=315;soft.height=157;
        var sx=soft.getContext('2d');sx.imageSmoothingEnabled=true;sx.drawImage(tc,0,0,315,157);
        var tc2=document.createElement('canvas');tc2.width=1024;tc2.height=512;var tx2=tc2.getContext('2d');tx2.imageSmoothingEnabled=true;tx2.drawImage(soft,0,0,1024,512);
        summaryState.landTint=tc2;
        summaryState.landDay=texLum(imgs[1],512,256);
        summaryState.landNight=texLum(imgs[2],512,256);
      }catch(err){console.warn('land mask unavailable',err);}
      finish();
    };
    img.onerror=function(){done++;if(done>=names.length)finish();console.warn('map texture failed',name);};
    img.src=base+'textures/'+name;
  });
}
function maskLandAt(lon,lat){
  var land=summaryState.landData;if(!land)return false;
  var x=Math.round((lon+180)/360*1023),y=Math.round((90-lat)/180*511);
  if(x<0||x>1023||y<0||y>511)return false;
  return land[y*1024+x]===1;
}
function sampleLum(arr,w,h,lon,lat){
  if(!arr)return 0;
  var x=Math.round((lon+180)/360*(w-1)),y=Math.round((90-lat)/180*(h-1));
  if(x<0||x>w-1||y<0||y>h-1)return 0;
  return arr[y*w+x]/255;
}
function headlinePlaceOf(item,code){
  var p=point(code)||{lon:0,lat:0,name:''};
  if(!item||!item.dataset)return {label:p.name,lon:p.lon,lat:p.lat};
  var lon=parseFloat(item.dataset.lon),lat=parseFloat(item.dataset.lat);
  if(isNaN(lon)||isNaN(lat))return {label:p.name,lon:p.lon,lat:p.lat};
  return {label:item.dataset.place||p.name,lon:lon,lat:lat};
}
function prebakeCountry(code){
  if(!flatSharp||!code||summaryState.open)return;
  if(!summaryState.landData){loadLandMask(function(){if(!summaryState.open&&!summaryState.target)prebakeCountry(code)});return;}
  bakeFlatMap(code,summaryState.place||null);
}
function prebakeHeadline(item){
  if(!item||summaryState.open)return;
  var country=item.closest?item.closest('.country'):null;
  var code=country?country.dataset.code:'';
  if(!code||!point(code))return;
  var place=headlinePlaceOf(item,code);
  if(!summaryState.landData){loadLandMask(function(){if(!summaryState.open)prebakeHeadline(item)});return;}
  bakeFlatMap(code,place);
}

/* 国旗点阵：复杂旗帜用官方矢量旗样量化成高分辨率调色板查找表，点阵按 u,v 面积采样，
   暗底配色做提亮映射；小型/复杂旗帜使用更密的点距与等比适配，保证旗面细节可辨。 */
var FLAG_REGION={US:[-125,-66,25,49.5],FR:[-5.5,9.8,41.2,51.3],ES:[-9.5,4.5,35.8,44],ZA:[16,33.2,-35,-21.8]};
var FLAG_MAIN={GB:1};                // 仅以最大主陆块 bbox 作为旗面区域（避免北爱/离岛拉宽变形）
var FLAG_BOX={CA:[-123,-73,40,65]};  // 加拿大：旗面定位到中部陆块，枫叶不被哈德逊湾掏空
var FLAG_FIT={GB:'contain',AU:'contain',KR:'contain',BR:'contain'};
var FLAG_STYLE={
  US:{rm:1.8},MX:{rm:1.8},ES:{rm:1.8},ZA:{rm:1.8},CN:{rm:1.8},IN:{rm:1.8},
  BR:{sp:4.0,rm:1.5},CA:{sp:2.8,rm:1.1},GB:{sp:2.6,rm:1.1},
  AU:{sp:3.0,rm:1.25},KR:{sp:2.4,rm:1.1}
};
var FLAG_TEX={"AU":{"w":144,"h":72,"pal":["#2b52b0","#ffffff","#e2223f"],"rows":["211111111000000000000000000000111222222111000000000000000000000011222221000000000000000000000000000000000000000000000000000000000000000000000000","222111111110000000000000000000111222222111000000000000000000001122222111000000000000000000000000000000000000000000000000000000000000000000000000","222221111111100000000000000000111222222111000000000000000000112222211111000000000000000000000000000000000000000000000000000000000000000000000000","112222211111111000000000000000111222222111000000000000000011222221111111000000000000000000000000000000000000000000000000000000000000000000000000","011122222111111110000000000000111222222111000000000000001122222111111110000000000000000000000000000000000000000000000000000000000000000000000000","000111222221111111100000000000111222222111000000000000112222211111111000000000000000000000000000000000000000000000000000000000000000000000000000","000001112222211111111000000000111222222111000000000011222221111111100000000000000000000000000000000000000000000000000000000000000000000000000000","000000011122222111111110000000111222222111000000001122222111111110000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000111222221111111100000111222222111000000112222211111111000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000001112222211111111000111222222111000011222221111111100000000000000000000000000000000000000000000001100000000000000000000000000000000000","000000000000011122222111111110111222222111001122222111111110000000000000000000000000000000000000000000000111111000000000000000000000000000000000","000000000000000111222221111111111222222111112222211111111000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","111111111111111111111111111111111222222111111111111111111111111111111111000000000000000000000000000000000111111100000000000000000000000000000000","111111111111111111111111111111111222222111111111111111111111111111111111000000000000000000000000000000000011110000000000000000000000000000000000","111111111111111111111111111111112222222211111111111111111111111111111111000000000000000000000000000000000011110000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000010010000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111222222111111111111111111111111111111111000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111222222111111111111111111111111111111111000000000000000000000000000000000000000000000000000010000000000000000000","000000000000000011111111222211111222222111111111122222111000000000000000000000000000000000000000000000000000000000000000010110100000000000000000","000000000000001111111122221110111222222111011111111222221110000000000000000000000000000000000000000000000000000000000000011111100000000000000000","000000000000111111112222111000111222222111000111111112222211100000000000000000000000000000000000000000000000000000000000001111100000000000000000","000000000011111111222211100000111222222111000001111111122222111000000000000000000000000000000000000000000000000000000000111111110000000000000000","000000001111111122221110000000111222222111000000011111111222221110000000000000000000000000100000000000000000000000000000001111000000000000000000","000000111111112222111000000000111222222111000000000111111112222211100000000000000000000111101000000000000000000000000000001111000000000000000000","000011111111222211100000000000111222222111000000000001111111122222111000000000000000000011111000000000000000000000000000001001000000000000000000","001111111122221110000000000000111222222111000000000000011111111222221110000000000000000111111000000000000000000000000000000000000000000000000000","111111112222111000000000000000111222222111000000000000000111111112222211000000000000001111111110000000000000000000000000000000000000000000000000","111111222211100000000000000000111222222111000000000000000001111111122222000000000000000011110000000000000000000000000000000000000000000000000000","111122221110000000000000000000111222222111000000000000000000011111111222000000000000000011010000000000000000000000000000000000000000000000000000","112222111000000000000000000000111222222111000000000000000000000111111112000000000000000010000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001111100000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000111000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000001000001110000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000001111011110111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000111111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000111111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000011111111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000011111111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000001111111111111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000111111111111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000011111111111111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000111111100000000000000000000000000000000000000000000000000000000000000000001100000000000000000000000000000000000","000000000000000000000000000000001111111100000000000000000000000000000000000000000000000000000000000000000111111000000000000000000000000000000000","000000000000000000000000000000001111011100000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","000000000000000000000000000000001110001100000000000000000000000000000000000000000000000000000000000000000111111100000000000000000000000000000000","000000000000000000000000000000001100000100000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010010000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"BR":{"w":144,"h":101,"pal":["#0b9a50","#ffcf1a","#3a3caa","#ffffff"],"rows":["000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000111111000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000001111111100000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000111111111111000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000001111111111111110000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000111111111111111111000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000011111111111111111111110000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000111111111111111111111111000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000011111111111111111111111111110000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000111111111111111111111111111111000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000011111111111111111111111111111111110000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000111111111111111111111111111111111111100000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000111111111111111222222222222111111111111111100000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000011111111111111222222222222222222111111111111110000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000001111111111111122222222222222222222222111111111111100000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011111111111112222222222222222222222222211111111111110000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000001111111111111222222222222222222222222222222111111111111100000000000000000000000000000000000000000000","000000000000000000000000000000000000000000011111111111112222222222222222222222222222222211111111111111000000000000000000000000000000000000000000","000000000000000000000000000000000000000001111111111111122222222222222222222222222222222221111111111111100000000000000000000000000000000000000000","000000000000000000000000000000000000000011111111111111222222222222222222222222222222222222111111111111111000000000000000000000000000000000000000","000000000000000000000000000000000000001111111111111112222222222222222222222222222222222222211111111111111100000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111122222222222222222222222222222222222222221111111111111111000000000000000000000000000000000000","000000000000000000000000000000000001111111111111111222222222222222222222222222222222222222222111111111111111100000000000000000000000000000000000","000000000000000000000000000000000111111111111111111222222222222222222222222222222222222222222111111111111111111000000000000000000000000000000000","000000000000000000000000000000001111111111111111112222222222222222222222222222222222222222222211111111111111111110000000000000000000000000000000","000000000000000000000000000000111111111111111111112222222222222222222222222222222222222222222221111111111111111111000000000000000000000000000000","000000000000000000000000000001111111111111111111122330330330033322222222222222222222222222222221111111111111111111110000000000000000000000000000","000000000000000000000000000111111111111111111111130303003000330033303322222222222222222222222221111111111111111111111000000000000000000000000000","000000000000000000000000011111111111111111111111303003000300030033303333033222222222222222222222111111111111111111111110000000000000000000000000","000000000000000000000000111111111111111111111111330332222222223333333330003033222222222222222222111111111111111111111111000000000000000000000000","000000000000000000000011111111111111111111111111222222222222222222222333330303032222222222222222111111111111111111111111110000000000000000000000","000000000000000000000111111111111111111111111111222222222222222222222222233330303032222222222222211111111111111111111111111100000000000000000000","000000000000000000011111111111111111111111111111222322222222222222222222222233033333322222222222211111111111111111111111111110000000000000000000","000000000000000000111111111111111111111111111112222222222222222222222222222222233030303222222222211111111111111111111111111111100000000000000000","000000000000000011111111111111111111111111111112222222222222222222222222222222222333030032222222211111111111111111111111111111110000000000000000","000000000000001111111111111111111111111111111112222222222222222222222222222222222223330333222222211111111111111111111111111111111100000000000000","000000000000011111111111111111111111111111111112222222222222222222222222222222222222230330032222211111111111111111111111111111111110000000000000","000000000000001111111111111111111111111111111112222222222222222222222222222222222222222303330222211111111111111111111111111111111110000000000000","000000000000000111111111111111111111111111111112222222222222222222222222222222222222222223303032211111111111111111111111111111111000000000000000","000000000000000001111111111111111111111111111112222222222222222222222222222222222222222222300303211111111111111111111111111111100000000000000000","000000000000000000111111111111111111111111111112222222222222222222222222222222222222222222223030311111111111111111111111111111000000000000000000","000000000000000000001111111111111111111111111111222222222222222222222222222222222222222222222303311111111111111111111111111100000000000000000000","000000000000000000000011111111111111111111111111222223222222222222222222222222222222222222222233111111111111111111111111111000000000000000000000","000000000000000000000001111111111111111111111111222222222222222222222222222222222222222222222223111111111111111111111111100000000000000000000000","000000000000000000000000011111111111111111111111222222222222222222222222222222222222222222222222111111111111111111111111000000000000000000000000","000000000000000000000000001111111111111111111111122222222222222222222222222222222222222223222222111111111111111111111100000000000000000000000000","000000000000000000000000000011111111111111111111122222222222222222222222222222222222222222222221111111111111111111110000000000000000000000000000","000000000000000000000000000001111111111111111111112222222222222222222222222222222222222222322221111111111111111111100000000000000000000000000000","000000000000000000000000000000011111111111111111112222222222222222222222222222222222222222222211111111111111111110000000000000000000000000000000","000000000000000000000000000000001111111111111111111222222222222222222222222222222222222223222211111111111111111100000000000000000000000000000000","000000000000000000000000000000000011111111111111111222222222222222222222222222222222222222222111111111111111110000000000000000000000000000000000","000000000000000000000000000000000000111111111111111122222222222222222222222222222222222222221111111111111111100000000000000000000000000000000000","000000000000000000000000000000000000011111111111111112222222222222222222222222222222222222221111111111111110000000000000000000000000000000000000","000000000000000000000000000000000000000111111111111112222222222222222222222222232222222222211111111111111000000000000000000000000000000000000000","000000000000000000000000000000000000000011111111111111222222222222222222222222222222222222111111111111110000000000000000000000000000000000000000","000000000000000000000000000000000000000000111111111111122222222222222222222222222222222221111111111111000000000000000000000000000000000000000000","000000000000000000000000000000000000000000011111111111111222222222222222222222222222222211111111111110000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000111111111111122222222222222222222222222221111111111111000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000001111111111111222222222222222222222222211111111111110000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000111111111111112222222222222222222221111111111111000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000001111111111111122222222222222221111111111111110000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000111111111111111111222222111111111111111111000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000001111111111111111111111111111111111111100000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000111111111111111111111111111111111111000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000001111111111111111111111111111111100000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000011111111111111111111111111111000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000001111111111111111111111111100000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000011111111111111111111111000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000001111111111111111111100000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000011111111111111110000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000001111111111111100000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000011111111110000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000111111100000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"CA":{"w":144,"h":72,"pal":["#dc3022","#ffffff"],"rows":["000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111100001111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111100001111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111000000111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111000000011111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111110000000011111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111100111110000000001111001111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111100001100000000001110001111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111100000000000000000000001111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111100000000000000000000001111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111110000000000000000000001111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111110000000000000000000011111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111110000000000000000000011111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111110000000000000000000011111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111110000000000000000000011111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111000000000000000000011111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111100111111000000000000000000111111001111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111100011111000000000000000000111110001111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111000011111000001111000000000000000000111100000111110000111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111000000000000000111000000000000000000111000000000000000111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111100000000000000011100000000000000000110000000000000001111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111100000000000000001100000000000000000110000000000000001111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111100000000000000000000000000000000000000000000000000001111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111110000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111110000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111110000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111110000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111000000000000000000000000000000000000000000000000000000111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111000000000000000000000000000000000000000000000000000000011111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111100000000000000000000000000000000000000000000000000001111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111110000000000000000000000000000000000000000000000000011111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111000000000000000000000000000000000000000000000000111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111110000000000000000000000000000000000000000000001111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111000000000000000000000000000000000000000000111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111100000000000000000000000000000000000000001111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111110000000000000000000000000000000000000011111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111100000000000000000000000000000000000111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111110000000000000000000000000000000011111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111000000000000000000000000000000111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111100000000000000000000000000001111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111100000000000000000000000000001111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111100000000000000000000000000001111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111100000000000000000000000000001111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111000000000000110011000000000000111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111000000111111110011111111000000111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111011111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110001111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110001111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110001111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111110011111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000","000000000000000000000000000000000000111111111111111111111111111111111111111111111111111111111111111111111111000000000000000000000000000000000000"]},"CN":{"w":144,"h":96,"pal":["#e8212b","#ffe600"],"rows":["000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000100110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000100000000000000000000101100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000001100000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000001110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000011110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000011110000000000000000000000000000001000100000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000011110000000000000000000000000000001111000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000111111000000000000000000000000000001111000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000111111000000000000000000000000000111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000111111111111111111111111100000000000000000001111100000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000011111111111111111111110000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000001111111111111111111100000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000011111111111111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000001111111111111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000011111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000011111111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000011111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000111111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000111111111111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000111110011111100000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000001111000000111100000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000001110000000011100000000000000000000000001111110000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000001100000000000110000000000000000000000011111000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000010000000000000010000000000000000000000001110000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000001111000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000110100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000011111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"ES":{"w":144,"h":96,"pal":["#c01b27","#f5bd00","#c29c1e","#b50027","#b2b2b2","#6a4a10","#2a5fc4","#d85aac","#a07e00","#006f46","#b60028","#dead00","#c8b100","#db4446","#3a2e22","#f6cb7e","#e6e6e6","#0045af","#ffffff"],"rows":["000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111211111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111211111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111112211111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","1111111111111111111111111111111111111111111128822282b1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","11111111111111111111111111111111111111112828111221112c821111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111211111112211111112111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111112111323332233320111211111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111112033303330033303330211111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111112033300302223223330211111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111223000300033232002111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111120000022220223301111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","1111111111111111111111111111111111111111122222220225222111111bb111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111113222111111222220002222111111300c11111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111110220111111222550030222111111055011111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111112202111333333333444444444111220211111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111112222111333323333444444444111222211111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111222111333222333444477444111222211111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111442111330222333447447474111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111442111332222233444777444111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111442111332222233444777444111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111440b15332222233444447444410004111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111132333033332222233044477744333202301111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111130240015332222233334774744430044003111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111100444111332262236663444744111444401111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111100440011333303062623444444110344431111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111443311232323066663044444110344111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111333011202323366263022220111333011111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111133332111202323236653323222111133331111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111133442111202323233332200220111144330111111111111111111111111111111111111111111111111111111111111111111111111111111","11111111111111111111111111111110244211120232323200a220332111144101111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111112442111202323232022022220111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111442111202323232003022232111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111442111202323232020023020111144111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111222111202323232a2230230a111222211111111111111111111111111111111111111111111111111111111111111111111111111111111","11111111111111111111111111111111222211120232323240232300a111222211111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111112224211102323232f0a222231116422421111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111146664611112023242044aa3a11119499491111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111146666611111114444944441111116666661111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"GB":{"w":144,"h":72,"pal":["#d92b46","#ffffff","#2b52b0"],"rows":["011111111111111112222222222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222222211111000000000000","000111111111111111122222222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222221111100000000000011","000001111111111111111222222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222111110000000000001111","000000011111111111111112222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222211111000000000000111111","000000000111111111111111122222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222221111100000000000011111111","000000000001111111111111111222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222111110000000000001111111111","110000000000011111111111111112222222222222222222222222222222111110000000000000001111222222222222222222222222222222211111000000000000111111111111","111100000000000111111111111111122222222222222222222222222222111110000000000000001111222222222222222222222222222221111100000000000011111111111111","211111000000000001111111111111111222222222222222222222222222111110000000000000001111222222222222222222222222222111110000000000001111111111111111","222111110000000000011111111111111112222222222222222222222222111110000000000000001111222222222222222222222222211111000000000000111111111111111122","222221111100000000000111111111111111122222222222222222222222111110000000000000001111222222222222222222222221111100000000000011111111111111112222","222222211111000000000001111111111111111222222222222222222222111110000000000000001111222222222222222222222111110000000000001111111111111111222222","222222222111110000000000011111111111111112222222222222222222111110000000000000001111222222222222222222211111000000000000111111111111111122222222","222222222221111100000000000111111111111111122222222222222222111110000000000000001111222222222222222221111100000000000011111111111111112222222222","222222222222211111000000000001111111111111111222222222222222111110000000000000001111222222222222222111110000000000001111111111111111222222222222","222222222222222111110000000000011111111111111112222222222222111110000000000000001111222222222222211111000000000000111111111111111122222222222222","222222222222222221111100000000000111111111111111122222222222111110000000000000001111222222222221111100000000000011111111111111112222222222222222","222222222222222222211111000000000001111111111111111222222222111110000000000000001111222222222111110000000000001111111111111111222222222222222222","222222222222222222222111110000000000011111111111111112222222111110000000000000001111222222211111000000000000111111111111111122222222222222222222","222222222222222222222221111100000000000111111111111111122222111110000000000000001111222221111100000000000011111111111111112222222222222222222222","222222222222222222222222211111000000000001111111111111111222111110000000000000001111222111110000000000001111111111111111222222222222222222222222","222222222222222222222222222111110000000000011111111111111112111110000000000000001111211111000000000000111111111111111122222222222222222222222222","222222222222222222222222222221111100000000000111111111111111111110000000000000001111111100000000000011111111111111112222222222222222222222222222","222222222222222222222222222222211111000000000001111111111111111110000000000000001111110000000000001111111111111111222222222222222222222222222222","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111110000000000000001111111111111111111111111111111111111111111111111111111111111111","222222222222222222222222222222211111111111111110000000000011111110000000000000001111111111111111100000000000111112222222222222222222222222222222","222222222222222222222222222221111111111111111000000000001111111110000000000000001111111111111111111000000000001111122222222222222222222222222222","222222222222222222222222222111111111111111100000000000111111111110000000000000001111211111111111111110000000000011111222222222222222222222222222","222222222222222222222222211111111111111110000000000011111122111110000000000000001111222111111111111111100000000000111112222222222222222222222222","222222222222222222222221111111111111111000000000001111112222111110000000000000001111222221111111111111111000000000001111122222222222222222222222","222222222222222222222111111111111111100000000000111111222222111110000000000000001111222222211111111111111110000000000011111222222222222222222222","222222222222222222211111111111111110000000000011111122222222111110000000000000001111222222222111111111111111100000000000111112222222222222222222","222222222222222221111111111111111000000000001111112222222222111110000000000000001111222222222221111111111111111000000000001111122222222222222222","222222222222222111111111111111100000000000111111222222222222111110000000000000001111222222222222211111111111111110000000000011111222222222222222","222222222222211111111111111110000000000011111122222222222222111110000000000000001111222222222222222111111111111111100000000000111112222222222222","222222222221111111111111111000000000001111112222222222222222111110000000000000001111222222222222222221111111111111111000000000001111122222222222","222222222111111111111111100000000000111111222222222222222222111110000000000000001111222222222222222222211111111111111110000000000011111222222222","222222211111111111111110000000000011111122222222222222222222111110000000000000001111222222222222222222222111111111111111100000000000111112222222","222221111111111111111000000000001111112222222222222222222222111110000000000000001111222222222222222222222221111111111111111000000000001111122222","222111111111111111100000000000111111222222222222222222222222111110000000000000001111222222222222222222222222211111111111111110000000000011111222","211111111111111110000000000011111122222222222222222222222222111110000000000000001111222222222222222222222222222111111111111111100000000000111112","111111111111111000000000001111112222222222222222222222222222111110000000000000001111222222222222222222222222222221111111111111111000000000001111","111111111111100000000000111111222222222222222222222222222222111110000000000000001111222222222222222222222222222222211111111111111110000000000011","111111111110000000000011111122222222222222222222222222222222111110000000000000001111222222222222222222222222222222222111111111111111100000000000","111111111000000000001111112222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222221111111111111111000000000","111111100000000000111111222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222211111111111111110000000","111110000000000011111122222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222111111111111111100000","111000000000001111112222222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222221111111111111111000","100000000000111111222222222222222222222222222222222222222222111110000000000000001111222222222222222222222222222222222222222222211111111111111110"]},"IN":{"w":144,"h":96,"pal":["#ff7a24","#128a4c","#ffffff","#2a36b8"],"rows":["000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222222233333333333222222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222223333232232333332222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222333332222222223333222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222223332222222222222233322222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222233322222222222222222332222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222333222222222222222222233222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222332222222222222222222233322222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222223322222223232222222322223322222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222223222222222232232323222222332222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233322222232323233232222222332222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222223223232333322322222232222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222232222222232223323232222222232222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222223323333333223322222233222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222232222222232333333232222222233222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222232222222222333333322222222233222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222222333233332233222222233222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222222233333322232222222233222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222222323222323323322222232222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233222222232323233232232222332222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222233322222322233232322222222332222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222223322223223232222322222223322222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222223332222222222222232222233322222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222332222222222222222222233222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222233222222222222222222333222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222223332222222222222223332222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222333222222222222333322222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222233332222222233332222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222222333333333333222222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222222222333333222222222222222222222222222222222222222222222222222222222222222222222","222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111"]},"KR":{"w":144,"h":96,"pal":["#ffffff","#1c2430","#dc2f3f","#1756c4"],"rows":["000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000001100000000000000000000000000000000000000000000000000000000000000000000001100000000000000000000000000000000000","000000000000000000000000000000000011110000000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","000000000000000000000000000000000111110000000000000000000000000000000000000000000000000000000000000000000011111000000000000000000000000000000000","000000000000000000000000000000000111100011000000000000000000000000000000000000000000000000000000000000110001111000000000000000000000000000000000","000000000000000000000000000000001111100111100000000000000000000000000000000000000000000000000000000001111001111100000000000000000000000000000000","000000000000000000000000000000011111000111100000000000000000000000000000000000000000000000000000000001111100111110000000000000000000000000000000","000000000000000000000000000000011110001111100100000000000000000000000000000000000000000000000000001000111100011110000000000000000000000000000000","000000000000000000000000000000111110011111000111000000000000000000000000000000000000000000000000011100111110011111000000000000000000000000000000","000000000000000000000000000001111100011110001111100000000000000000000000000000000000000000000000111100011111001111000000000000000000000000000000","000000000000000000000000000001111000111110011111000000000000000000000000000000000000000000000000111110001111000110000000000000000000000000000000","000000000000000000000000000011111001111100011110000000000000000000000000000000000000000000000000011111001111100000010000000000000000000000000000","000000000000000000000000000111110001111000111110000000000000000000000000000000000000000000000000001111000111110000111000000000000000000000000000","000000000000000000000000000111100011111001111100000000000000000000000000000000000000000000000000001111100011110001111000000000000000000000000000","000000000000000000000000001111100111110001111000000000000000000000000000000000000000000000000000000111110011111001111100000000000000000000000000","000000000000000000000000011111000111100011111000000000000000000000000022222000000000000000000000000011110001111100111110000000000000000000000000","000000000000000000000000011110001111100111110000000000000000000002222222222222220000000000000000000011110000111100011110000000000000000000000000","000000000000000000000000111110011111000111100000000000000000002222222222222222222200000000000000000001100000111110011111000000000000000000000000","000000000000000000000001111100011110001111100000000000000000222222222222222222222222000000000000000000000100011111001111100000000000000000000000","000000000000000000000001111000111110011111000000000000000022222222222222222222222222220000000000000000011110001111000111100000000000000000000000","000000000000000000000001111001111100011110000000000000000222222222222222222222222222222000000000000000011111001111100111110000000000000000000000","000000000000000000000000110001111000111110000000000000002222222222222222222222222222222200000000000000001111000111110011000000000000000000000000","000000000000000000000000000011111001111100000000000000022222222222222222222222222222222220000000000000001111100011110000000000000000000000000000","000000000000000000000000000011110001111000000000000000222222222222222222222222222222222222000000000000000111110011111000000000000000000000000000","000000000000000000000000000001100011111000000000000002222222222222222222222222222222222222200000000000000011110001110000000000000000000000000000","000000000000000000000000000000000111110000000000000022222222222222222222222222222222222222220000000000000011111000000000000000000000000000000000","000000000000000000000000000000000111100000000000000022222222222222222222222222222222222222220000000000000001111100000000000000000000000000000000","000000000000000000000000000000000111100000000000000222222222222222222222222222222222222222222000000000000000111000000000000000000000000000000000","000000000000000000000000000000000001000000000000000222222222222222222222222222222222222222222000000000000000110000000000000000000000000000000000","000000000000000000000000000000000000000000000000002222222222222222222222222222222222222222222200000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000002222222222222222222222222222222222222222222200000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000002222222222222222222222222222222222222222222220000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000032222222222222222222222222222222222222222222220000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000032222222222222222222222222222222222222222222220000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000032222222222222222222222222222233333332222222220000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000032222222222222222222222222233333333333322222222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333222222222222222222222222333333333333333222222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333222222222222222222222233333333333333333322222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333322222222222222222222233333333333333333332222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333322222222222222222222333333333333333333332222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333332222222222222222223333333333333333333333222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000333333222222222222222233333333333333333333333222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000033333322222222222222333333333333333333333333222000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000033333333222222222233333333333333333333333333320000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000033333333333222233333333333333333333333333333320000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000033333333333333333333333333333333333333333333320000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000033333333333333333333333333333333333333333333320000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000003333333333333333333333333333333333333333333300000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000003333333333333333333333333333333333333333333300000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000333333333333333333333333333333333333333333300000000000000000000000000000000000000000000000000","000000000000000000000000000000000011000000000000000333333333333333333333333333333333333333333000000000000000111000000000000000000000000000000000","000000000000000000000000000000000111100000000000000033333333333333333333333333333333333333333000000000000001111100000000000000000000000000000000","000000000000000000000000000000000111110000000000000033333333333333333333333333333333333333330000000000000001111000000000000000000000000000000000","000000000000000000000000000001100011110000000000000003333333333333333333333333333333333333300000000000000011111001100000000000000000000000000000","000000000000000000000000000011110011111000000000000000333333333333333333333333333333333333000000000000000111110011111000000000000000000000000000","000000000000000000000000000011111001111100000000000000033333333333333333333333333333333333000000000000000111100011110000000000000000000000000000","000000000000000000000000110011111000111100000000000000003333333333333333333333333333333330000000000000001111100111110011000000000000000000000000","000000000000000000000001111001111100111110000000000000000333333333333333333333333333333000000000000000011111001111100011100000000000000000000000","000000000000000000000001111000111110011111000000000000000033333333333333333333333333330000000000000000011110001111000111110000000000000000000000","000000000000000000000001111100111110001111000000000000000000333333333333333333333333300000000000000000000110011111001111100000000000000000000000","000000000000000000000000111110011111001111100000000000000000033333333333333333333330000000000000000001000000111110001111000000000000000000000000","000000000000000000000000011110001111000111110000000000000000000033333333333333330000000000000000000001110000111100011111000000000000000000000000","000000000000000000000000011111001110000011110000000000000000000000003333333330000000000000000000000011111000011100111110000000000000000000000000","000000000000000000000000001111100100000011111000000000000000000000000000000000000000000000000000000111110000000000111100000000000000000000000000","000000000000000000000000000111100000111001111100000000000000000000000000000000000000000000000000000111100011000001111100000000000000000000000000","000000000000000000000000000111110001111000111100000000000000000000000000000000000000000000000000001111100111100000111000000000000000000000000000","000000000000000000000000000011111001111100111110000000000000000000000000000000000000000000000000011111001111100000010000000000000000000000000000","000000000000000000000000000001111000111110011111000000000000000000000000000000000000000000000000011110001111000110000000000000000000000000000000","000000000000000000000000000001111100111110001111000000000000000000000000000000000000000000000000111110011111001111000000000000000000000000000000","000000000000000000000000000000111110011111001111000000000000000000000000000000000000000000000000111100111110001111000000000000000000000000000000","000000000000000000000000000000011110001111000110000000000000000000000000000000000000000000000000001000111100011111000000000000000000000000000000","000000000000000000000000000000011111001111100000000000000000000000000000000000000000000000000000000001111100111110000000000000000000000000000000","000000000000000000000000000000001111100111100000000000000000000000000000000000000000000000000000000001111000111100000000000000000000000000000000","000000000000000000000000000000000111100011000000000000000000000000000000000000000000000000000000000000110001111100000000000000000000000000000000","000000000000000000000000000000000111110000000000000000000000000000000000000000000000000000000000000000000011111000000000000000000000000000000000","000000000000000000000000000000000011111000000000000000000000000000000000000000000000000000000000000000000011110000000000000000000000000000000000","000000000000000000000000000000000001110000000000000000000000000000000000000000000000000000000000000000000001110000000000000000000000000000000000","000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"MX":{"w":144,"h":82,"pal":["#d4263c","#0c8258","#ffffff","#a9b46c","#7a4a22","#22a0a8","#a45a28","#879b3e","#e0b474","#d2d2b8","#e3e0d6","#c18034","#fff5df","#b7bb80","#ffb866","#9fd0d0","#4ad2ea","#ffd44d","#5c3a1e","#e8bd7e","#9a5024","#d0903a","#48443c","#a85828","#8c5524","#b0903c","#0e7a6e","#a05824","#4a4238","#805226","#5a4a3a","#f46c84"],"rows":["111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222888722222222222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222222222222228p466b66222222222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222222222222722bb66s46n82222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222a2228j3892b66s47m6222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222229922l8obbkab86s6irm622222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222222d229hhjb686b86446i4i62222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222222298eh29jb7i4n6t4m64442222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222228h22b8644664irs6446222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222229d23jjl44rst643b444222222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222222222292273844i664o8l4b44322222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222hd2232228684444668844b74422222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222322228b8o4it664kn4i64422222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222222a2db222b84b48n4222k9232422222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222229adbhhh2n44738422222632422222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222322222d2223h2848434i422223i2422272222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222223322v22292hhbh8b48m44t4222222422973222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222277a222v22ddhhhh8bbr4444444222cu22333222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222279222v5f222222bn32riiu44o4222322232222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222j9222555222v2222222444u444422222c22222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222222553fva22222224422u4u228222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222332222555555f572mhhhh22222v2223322222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222223772222c55555555f35ff22f5vv2237322222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222233722222222255555f5555f55522233322222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222223c2222g2222222f55525555222223222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222ac22222ggg2l9975c2222h2222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222332222gggeee55eeff222277322222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222223772222ggeeeeeegga222233322222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222333222c22leeeeee22222333222222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222222229d22222222222c332d222222222222222000000000000000000000000000000000000000000000000","1111111111111111111111111111111111111111111111112222222222222222337772a5022377322222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222223333321022333222222222222222222000000000000000000000000000000000000000000000000","11111111111111111111111111111111111111111111111122222222222222222222221v020222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000"]},"US":{"w":144,"h":76,"pal":["#d22a49","#ffffff","#2b52b0"],"rows":["222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222111122222211122222211112222221112222222111222222111122000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222211222222211122222221122222221112222222111222222211222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222211222222211122222221122222221112222222111222222211222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222211111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222122222222212222222211222222221222222222122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222221112222222111222222211222222211122222221122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222221112222222111222222211222222211122222221122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222222222222222222222222222222222222222222222222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222212222222221222222222122222222122222222212222222212222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222111222222211122222221112222221112222222111222222111222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222211222222211122222221122222222112222222111222222211222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222122222222212222222212222222221222222222122222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222221112222222111222222111122222211122222221112222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222112222222111222222211222222211122222221122222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222212222222221222222222122222222122222222212222222212222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222111122222211122222211112222221112222222111222222111122111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222211222222211122222221122222222112222222112222222211222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222222222222222222222222222222222222222222222222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222122222222212222222212222222221222222222122222222200000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222221111222222111222222111122222211122222211112222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222112222222112222222211222222211122222221122222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222212222222221222222222122222222122222222212222222212222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222111122222211122222211112222221111222222111222222111122000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222211222222211122222221122222222112222222112222222211222200000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222122222222212222222212222222221222222222122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222221112222222111222222211222222211122222221122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222112222222111222222211222222211122222221122222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222212222222122222222222222222222122222222222222222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","222222222222221222222222122222222122222222212222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222111222222211122222221112222221112222222111222222111222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222211222222211122222221122222222112222222111222222211222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222212122222221212222222212222222122222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","222222222222222222222222222222222222222222222222222222222000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"]},"ZA":{"w":144,"h":96,"pal":["#0b8355","#e03c31","#2440b8","#ffffff","#232b36","#ffb81c"],"rows":["000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111111","555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111111","445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111111","444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111111","444445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111111","444444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111111","444444445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111111","444444444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111111","444444444445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111111","444444444444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111111","444444444444445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111111","444444444444444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111111","444444444444444445555555555500000000000000000000000000000000000333333333331111111111111111111111111111111111111111111111111111111111111111111111","444444444444444444555555555555000000000000000000000000000000000003333333333311111111111111111111111111111111111111111111111111111111111111111111","444444444444444444445555555555500000000000000000000000000000000000333333333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444555555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444445555555555500000000000000000000000000000000000333333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444555555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444445555555555500000000000000000000000000000000000333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444444555555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444444445555555555500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444555555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444445555555555500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444555555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444445555555555500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444555555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444445555555555500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444555555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444445555555555500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444444555555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444444455555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444445555555555550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444444455555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444445555555555550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444444455555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444445555555555550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444444455555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444445555555555550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444444455555555555000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444445555555555550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000","444444444444444444444444444455555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444445555555555550000000000000000000000000000000000033333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444444455555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444445555555555550000000000000000000000000000000000033333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444444455555555555000000000000000000000000000000000003333333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444445555555555550000000000000000000000000000000000033333333333333333333333333333333333333333333333333333333333333333333333333333","444444444444444444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222","444444444444444445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222","444444444444444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222","444444444444445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222","444444444444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222","444444444445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222","444444444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222","444444445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222222","444444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222","444445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222","444455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222","445555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222","455555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555555550000000000000000000000000000000000033333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555550000000000000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","555000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","550000000000000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000003333333333322222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222","000000000000000000333333333333222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222222"]}};
var FLAG_COUNTS=new Array(40);
var RING_METRICS={};
function flagLutColor(tex,u,v,du,dv,N){
  if(u<0)u=0;else if(u>1)u=1;
  if(v<0)v=0;else if(v>1)v=1;
  var W=tex.w,H=tex.h,pal=tex.pal,plen=pal.length,rows=tex.rows;
  var cx=u*W-.5,cy=v*H-.5;
  for(var i=0;i<plen;i++)FLAG_COUNTS[i]=0;
  for(var iy=0;iy<N;iy++){
    var fy=cy+((iy+.5)/N-.5)*dv;
    var ty=Math.floor(fy+.5);if(ty<0)ty=0;else if(ty>=H)ty=H-1;
    var row=rows[ty];
    for(var ix=0;ix<N;ix++){
      var fx=cx+((ix+.5)/N-.5)*du;
      var tx=Math.floor(fx+.5);if(tx<0)tx=0;else if(tx>=W)tx=W-1;
      var ch=row.charCodeAt(tx),ci=ch<58?ch-48:ch-87;
      FLAG_COUNTS[ci]++;
    }
  }
  var best=0,bc=-1;
  for(var k=0;k<plen;k++){var c=FLAG_COUNTS[k];if(c>bc){bc=c;best=k;}}
  return pal[best];
}
function countryRingMetrics(code){
  if(RING_METRICS[code])return RING_METRICS[code];
  var shapes=(typeof COUNTRY_SHAPES!=='undefined'&&COUNTRY_SHAPES&&COUNTRY_SHAPES.countries)?COUNTRY_SHAPES.countries[code]:null;
  var list=[],maxA=0,maxRing=null;
  if(shapes&&shapes.rings){
    shapes.rings.forEach(function(ring){
      if(!ring||ring.length<3)return;
      var minLon=Infinity,maxLon=-Infinity,minLat=Infinity,maxLat=-Infinity,area=0;
      for(var k=0;k<ring.length;k++){
        var lon=ring[k][0],lat=ring[k][1],prev=ring[(k+ring.length-1)%ring.length];
        if(lon<minLon)minLon=lon;if(lon>maxLon)maxLon=lon;
        if(lat<minLat)minLat=lat;if(lat>maxLat)maxLat=lat;
        area+=lon*prev[1]-prev[0]*lat;
      }
      area=Math.abs(area)*.5;if(area>maxA){maxA=area;maxRing=list.length;}
      list.push({minLon:minLon,maxLon:maxLon,minLat:minLat,maxLat:maxLat,area:area});
    });
  }
  return (RING_METRICS[code]={rings:list,maxA:maxA,maxRing:maxRing});
}
function flagColorFor(code,u,v){
  switch(code){
    case 'RU': return v<1/3?'#FFFFFF':v<2/3?'#2B56C4':'#D8283E';
    case 'JP': {var jdx=(u-.5)*1.5,jdy=v-.5;return jdx*jdx+jdy*jdy<.09?'#D92C49':'#FFFFFF';}
    case 'ID': return v<.5?'#E8303A':'#FFFFFF';
    case 'DE': return v<1/3?'#2A3038':v<2/3?'#DD0000':'#FFCE00';
    case 'FR': return u<1/3?'#2754AD':u<2/3?'#FFFFFF':'#D8283E';
    case 'IT': return u<1/3?'#12A35A':u<2/3?'#FFFFFF':'#E03544';
    default: return FOCUS_COLORS[code]||'#8FC7FF';
  }
}
function bakeFlatMap(codeOverride,placeOverride){
  var code=codeOverride||summaryState.code;
  if(!flatSharp||!code)return;
  var p=point(code);if(!p)return;
  var place=placeOverride||summaryState.place||null;
  var c=summaryCenter(code,place);
  var cLon=c.lon,cLat=c.lat;
  summaryLayout(code,place);
  var key=summaryMapKey(code,place);
  if(summaryState.mapKey===key&&summaryState.mapCode===code)return;
  if(!summaryState.landData){loadLandMask(function(){bakeFlatMap(code,place)});return;}
  var __t0=performance.now();
  var w=window.innerWidth,h=window.innerHeight;
  var fx=summaryState.focalX,fy=summaryState.focalY,ppd=summaryState.pxPerDeg;
  var mobile=w<=760;
  var dpr=Math.min(window.devicePixelRatio||1,2);
  var pxW=Math.max(1,Math.round(w*dpr)),pxH=Math.max(1,Math.round(h*dpr));
  flatSharp.width=pxW;flatSharp.height=pxH;flatSoft.width=pxW;flatSoft.height=pxH;
  var ctx=flatSharp.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  // 海洋底色
  var bg=ctx.createRadialGradient(fx,fy,0,fx,fy,Math.max(w,h)*.92);
  bg.addColorStop(0,'#08203a');bg.addColorStop(.42,'#041527');bg.addColorStop(1,'#020811');
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  // 陆地淡底色
  if(summaryState.landTint){
    var wx=fx+(-180-cLon)*ppd,wy=fy-(90-cLat)*ppd,ww=360*ppd,wh=180*ppd;
    ctx.save();
    ctx.globalAlpha=mobile?.08:.105;
    ctx.imageSmoothingEnabled=true;
    ctx.drawImage(summaryState.landTint,wx,wy,ww,wh);
    ctx.restore();
  }
  var rgb=hexRgb(FOCUS_COLORS[code]||'#8FC7FF'),rc=rgb[0],gc=rgb[1],bc=rgb[2];
  var focusR=mobile?w*.36:Math.min(320,w*.20);
  function toLon(sx){return cLon+(sx-fx)/ppd;}
  function toLat(sy){return cLat-(sy-fy)/ppd;}
  function dotColor(sx,sy,alpha,warm){
    var dx=sx-fx,dy=sy-fy,d=Math.sqrt(dx*dx+dy*dy);
    var wgt=Math.max(0,1-d/focusR);wgt=wgt*wgt*(3-2*wgt)*.62;
    var baseR=198+57*warm,baseG=221+4*warm,baseB=247-65*warm;
    var r=Math.round(baseR+(rc-baseR)*wgt),g=Math.round(baseG+(gc-baseG)*wgt),b=Math.round(baseB+(bc-baseB)*wgt);
    return 'rgba('+r+','+g+','+b+','+Math.min(1,alpha*(1+wgt*.28)).toFixed(3)+')';
  }
  var oceanSp=mobile?11:13;
  ctx.fillStyle='#5b8cc0';
  for(var row=0,y=-oceanSp;y<h+oceanSp;y+=oceanSp*.866,row++){
    for(var x=(row&1?oceanSp*.5:0)-oceanSp*1.5;x<w+oceanSp;x+=oceanSp){
      var jx=x+(hashed(x,y)-.5)*oceanSp*.55,jy=y+(hashed(y,x)-.5)*oceanSp*.55;
      if(jx<0||jx>w||jy<0||jy>h)continue;
      var lon=toLon(jx),lat=toLat(jy);
      if(lon<-180||lon>180||lat>90||lat<-90)continue;
      if(maskLandAt(lon,lat))continue;
      var orad=.42+hashed(jx*1.3,jy*1.7)*.32;
      ctx.globalAlpha=.14+hashed(jx*2.1,jy*.7)*.14;
      ctx.beginPath();ctx.arc(jx,jy,orad,0,6.2832);ctx.fill();
    }
  }
  var landSp=mobile?4.9:5.4,lastFill='';
  for(var row2=0,y2=-landSp;y2<h+landSp;y2+=landSp*.866,row2++){
    for(var x2=(row2&1?landSp*.5:0)-landSp*1.5;x2<w+landSp;x2+=landSp){
      var px2=x2+(hashed(x2*1.1,y2*1.3)-.5)*landSp*.66,py2=y2+(hashed(y2*.9,x2*1.7)-.5)*landSp*.66;
      if(px2<0||px2>w||py2<0||py2>h)continue;
      var lon2=toLon(px2),lat2=toLat(py2);
      if(lon2<-180||lon2>180||lat2>90||lat2<-90)continue;
      if(!maskLandAt(lon2,lat2))continue;
      var day=sampleLum(summaryState.landDay,512,256,lon2,lat2);
      var night=sampleLum(summaryState.landNight,512,256,lon2,lat2);
      night=Math.max(0,night-.05)/.95;var nightI=night*night*Math.min(1,night*1.7+.25);
      var h1=hashed(px2*.7,py2*1.9),h2=hashed(px2*1.7,py2*.3);
      var lrad=(.5+h1*.44)*(mobile?.94:1)*(0.82+.32*day+.58*nightI);
      lrad=Math.max(.34,Math.min(1.45,lrad));
      var lalpha=Math.min(.98,(.44+.4*day+.55*nightI)*(.76+.24*h2));
      var fill=dotColor(px2,py2,lalpha,Math.min(1,nightI*.9));
      if(fill!==lastFill){ctx.fillStyle=fill;lastFill=fill;}
      ctx.globalAlpha=1;
      ctx.beginPath();ctx.arc(px2,py2,lrad,0,6.2832);ctx.fill();
    }
  }
  ctx.globalAlpha=1;
  // 国界与海岸线
  ctx.lineJoin='round';ctx.lineCap='round';
  ctx.strokeStyle='rgba(172,204,240,0.34)';
  ctx.lineWidth=mobile?.55:.65;
  ctx.beginPath();
  (ARCS.arcs||[]).forEach(function(arc){
    for(var i=0;i+3<arc.length;i+=2){
      if(Math.abs(arc[i+2]-arc[i])>120)continue;
      var ax=fx+(arc[i]-cLon)*ppd,ay=fy-(arc[i+1]-cLat)*ppd;
      var bx=fx+(arc[i+2]-cLon)*ppd,by=fy-(arc[i+3]-cLat)*ppd;
      if((ax<-40&&bx<-40)||(ax>w+40&&bx>w+40)||(ay<-40&&by<-40)||(ay>h+40&&by>h+40))continue;
      ctx.moveTo(ax,ay);ctx.lineTo(bx,by);
    }
  });
  ctx.stroke();
  // 边缘压暗
  var vg=ctx.createRadialGradient(fx,fy,Math.min(w,h)*.26,fx,fy,Math.max(w,h)*.82);
  vg.addColorStop(0,'rgba(2,8,17,0)');vg.addColorStop(1,'rgba(2,8,17,.55)');
  ctx.fillStyle=vg;ctx.fillRect(0,0,w,h);
  // 选中国家：领土内改用国旗配色点阵 + 区域色描边柔光
  var shapes=(typeof COUNTRY_SHAPES!=='undefined'&&COUNTRY_SHAPES&&COUNTRY_SHAPES.countries)?COUNTRY_SHAPES.countries[code]:null;
  if(shapes&&shapes.rings&&shapes.rings.length){
    var metrics=countryRingMetrics(code);
    var region=FLAG_REGION[code]||null;
    var mainOnly=!!FLAG_MAIN[code];
    var picked=[];
    metrics.rings.forEach(function(m,idx){
      if(region){
        var cx=(m.minLon+m.maxLon)/2,cy=(m.minLat+m.maxLat)/2;
        if(cx>=region[0]&&cx<=region[1]&&cy>=region[2]&&cy<=region[3])picked.push(m);
      }else if(mainOnly){
        if(idx===metrics.maxRing)picked.push(m);
      }else if(m.area>=metrics.maxA*.02){
        picked.push(m);
      }
    });
    if(!picked.length&&metrics.rings.length)picked=[metrics.rings[0]];
    var dMinLon=Infinity,dMaxLon=-Infinity,dMinLat=Infinity,dMaxLat=-Infinity;
    picked.forEach(function(m){
      if(m.minLon<dMinLon)dMinLon=m.minLon;if(m.maxLon>dMaxLon)dMaxLon=m.maxLon;
      if(m.minLat<dMinLat)dMinLat=m.minLat;if(m.maxLat>dMaxLat)dMaxLat=m.maxLat;
    });
    if(!isFinite(dMinLon)){dMinLon=-180;dMaxLon=180;dMinLat=-90;dMaxLat=90;}
    var flagBox=FLAG_BOX[code];
    if(flagBox){dMinLon=flagBox[0];dMaxLon=flagBox[1];dMinLat=flagBox[2];dMaxLat=flagBox[3];}
    // 点阵绘制范围：所有可见领土（含离岛/海外领地），限制在视口内
    var dotX0=w,dotY0=h,dotX1=0,dotY1=0,hasDot=false;
    metrics.rings.forEach(function(m){
      var sx0=fx+(m.minLon-cLon)*ppd,sx1=fx+(m.maxLon-cLon)*ppd;
      if(sx0>sx1){var st=sx0;sx0=sx1;sx1=st;}
      var sy0=fy-(m.maxLat-cLat)*ppd,sy1=fy-(m.minLat-cLat)*ppd;
      if(sy0>sy1){var st2=sy0;sy0=sy1;sy1=st2;}
      if(sx1<0||sx0>w||sy1<0||sy0>h)return;
      dotX0=Math.min(dotX0,Math.max(0,sx0));dotX1=Math.max(dotX1,Math.min(w,sx1));
      dotY0=Math.min(dotY0,Math.max(0,sy0));dotY1=Math.max(dotY1,Math.min(h,sy1));
      hasDot=true;
    });
    if(!hasDot||dotX1-dotX0<1||dotY1-dotY0<1){dotX0=0;dotY0=0;dotX1=w;dotY1=h;}
    function traceShape(){
      ctx.beginPath();
      shapes.rings.forEach(function(ring){
        if(ring.length<3)return;
        for(var k=0;k<ring.length;k++){
          var rx=fx+(ring[k][0]-cLon)*ppd,ry=fy-(ring[k][1]-cLat)*ppd;
          if(k===0||Math.abs(ring[k][0]-ring[k-1][0])>120)ctx.moveTo(rx,ry);else ctx.lineTo(rx,ry);
        }
        ctx.closePath();
      });
    }
    ctx.save();
    traceShape();
    ctx.fillStyle='rgba(4,16,29,0.62)';ctx.fill();
    ctx.clip();
    var ot=FLAG_TEX[code]||null;
    var st=FLAG_STYLE[code]||{};
    var dscale=mobile?1:(5.1/4.7);
    var flagSp=(st.sp||4.7)*(mobile?1:dscale);
    var radmul=(st.rm||1.8)*(mobile?1:dscale);
    var jit=st.j!==undefined?st.j:.08;
    // 旗帜纹样映射到主要领土范围（不随视口裁剪变形；海外领地/远岛按边缘色补齐）
    var domX0=fx+(dMinLon-cLon)*ppd;
    var domY0=fy-(dMaxLat-cLat)*ppd;
    var domW=Math.max(1,(dMaxLon-dMinLon)*ppd);
    var domH=Math.max(1,(dMaxLat-dMinLat)*ppd);
    var fit=FLAG_FIT[code]||'fill';
    var fw=domW,fh=domH;
    if(ot&&fit==='contain'){
      var fa=ot.w/ot.h;
      if(domW/domH>fa){fh=domH;fw=fh*fa;}else{fw=domW;fh=fw/fa;}
    }
    var sfoot=.94;
    var duTex=ot?(flagSp*sfoot/fw)*ot.w:0,dvTex=ot?(flagSp*sfoot/fh)*ot.h:0;
    var gx0=Math.max(0,dotX0-flagSp),gx1=Math.min(w,dotX1+flagSp);
    var gy0=Math.max(0,dotY0-flagSp),gy1=Math.min(h,dotY1+flagSp);
    for(var fyrow=gy0,row3=0;fyrow<=gy1;fyrow+=flagSp*.866,row3++){
      for(var fxcol=gx0+(row3&1?flagSp*.5:0)-flagSp;fxcol<=gx1+flagSp;fxcol+=flagSp){
        var jx2=fxcol+(hashed(fxcol*1.3,fyrow*1.9)-.5)*flagSp*jit;
        var jy2=fyrow+(hashed(fyrow*1.1,fxcol*1.7)-.5)*flagSp*jit;
        if(jx2<0||jx2>w||jy2<0||jy2>h)continue;
        var u0=(jx2-domX0)/domW;
        var v0=(jy2-domY0)/domH;
        var u=u0,v=v0;
        if(ot&&fit==='contain'){
          u=(u0*domW-(domW-fw)*.5)/fw;
          v=(v0*domH-(domH-fh)*.5)/fh;
        }
        ctx.fillStyle=ot?flagLutColor(ot,u,v,duTex,dvTex,5):flagColorFor(code,u,v);
        ctx.globalAlpha=.94;
        var rr2=(.56+hashed(jx2*.7,jy2*1.3)*.42)*(mobile?.94:1)*radmul;
        ctx.beginPath();ctx.arc(jx2,jy2,rr2,0,6.2832);ctx.fill();
      }
    }
    ctx.restore();
    ctx.save();
    traceShape();
    ctx.shadowColor='rgba('+rc+','+gc+','+bc+',0.85)';ctx.shadowBlur=14;
    ctx.strokeStyle='rgba('+rc+','+gc+','+bc+',0.96)';ctx.lineWidth=mobile?1.05:1.25;ctx.stroke();
    ctx.restore();
  }
  // 烘焙柔焦层（一次性 canvas 模糊，避免动画期间 CSS filter 抖动）
  var sctx=flatSoft.getContext('2d');
  sctx.setTransform(1,0,0,1,0,0);sctx.clearRect(0,0,pxW,pxH);
  try{sctx.filter='blur('+(mobile?6:9)+'px)';}catch(_){}
  sctx.drawImage(flatSharp,0,0);
  try{sctx.filter='none';}catch(_){}
  summaryState.mapKey=key;summaryState.mapCode=code;summaryState.bakeMs=performance.now()-__t0;
}
function updateSummary(now,dt){
  if(!summaryState.open&&summaryState.progress<=0){if(flatRoot)flatRoot.style.opacity='0';return;}
  var p=summaryState.progress;
  if(reduce){p=summaryState.target;summaryState.progress=p;}
  else if(p<summaryState.target){p=Math.min(summaryState.target,p+dt*1000/1650);summaryState.progress=p;}
  else if(p>summaryState.target){p=Math.max(summaryState.target,p-dt*1000/1250);summaryState.progress=p;}
  // 先推近到与平面同尺度（0–.52），短暂停顿（.52–.56），再慢慢叠化成平面（.56–.88）
  var pushT=easeInOutQuart(smooth01(p/0.52));
  var flatT=smooth01((p-0.56)/0.32);
  var flatMix=flatT;
  var focusOp=smooth01((p-0.84)/0.16);
  var endDir=summaryState.targetDir;
  if(endDir&&camera&&controls){
    var startDir=summaryState.startDir||endDir;
    var startDist=summaryState.startDist||countryDistance;
    var dir=endDir;
    if(summaryState.slerpQuat){var q=new THREE.Quaternion().slerp(summaryState.slerpQuat,pushT);dir=startDir.clone().applyQuaternion(q);}
    var dist=startDist+(summaryState.pushedDist-startDist)*pushT;
    camera.position.copy(dir).multiplyScalar(dist);camera.lookAt(0,0,0);
  }
  var expectedKey=summaryState.code?summaryMapKey(summaryState.code,summaryState.place):'';
  if(expectedKey&&summaryState.mapKey!==expectedKey&&(p>=0.12||reduce))bakeFlatMap(summaryState.code,summaryState.place);
  var mapReady=!expectedKey||summaryState.mapKey===expectedKey;
  summaryState.covered=summaryState.open&&mapReady&&flatMix>=1;
  if(flatRoot){
    flatRoot.style.opacity=(mapReady?flatMix:0).toFixed(3);
    var settle=1.022-0.022*flatT;
    flatRoot.style.transformOrigin=summaryState.focalX.toFixed(1)+'px '+summaryState.focalY.toFixed(1)+'px';
    flatRoot.style.transform='translateZ(0) scale('+settle.toFixed(4)+')';
  }
  if(focusEl){
    focusEl.style.opacity=focusOp.toFixed(3);
    focusEl.style.setProperty('--focus-color',FOCUS_COLORS[summaryState.code]||'#8FC7FF');
    focusEl.style.transform='translate3d('+summaryState.focalX.toFixed(1)+'px,'+summaryState.focalY.toFixed(1)+'px,0) scale('+(0.78+0.22*focusOp).toFixed(3)+')';
    var fl=focusEl.querySelector('.map-focus-label'),lt=summaryState.place&&summaryState.place.label?('新闻位置 · '+summaryState.place.label):'';
    if(fl&&fl.textContent!==lt)fl.textContent=lt;
  }
  if(p<=0&&summaryState.target<=0&&!summaryState.open)finalizeSummary();
}
function finalizeSummary(){
  summaryState.progress=0;summaryState.open=false;summaryState.target=0;summaryState.covered=false;
  body.classList.remove('has-summary','is-summary-open');
  if(flatRoot)flatRoot.style.opacity='0';
  if(focusEl)focusEl.style.opacity='0';
  if(summaryDrawer)summaryDrawer.setAttribute('aria-hidden','true');
  var pt=summaryState.code?point(summaryState.code):null;
  if(pt&&pt.v&&camera){camera.position.copy(pt.v.clone().normalize().multiplyScalar(countryDistance));camera.lookAt(0,0,0);}
  if(controls){controls.enabled=true;controls.update();}
  if(activeEvent||pinnedEvent)clearEvent();
  clearHover();hideHint();
  suppressHoverEvent=true;
  var release=function(){suppressHoverEvent=false;document.removeEventListener('pointermove',release);};
  document.addEventListener('pointermove',release,{passive:true});
  summaryState.code=null;summaryState.place=null;summaryState.targetDir=null;
  if(summaryTrigger&&summaryTrigger.focus){try{summaryTrigger.focus({preventScroll:true});}catch(_){}}
  summaryTrigger=null;
  measureUi();
}
function openSummaryDrawer(code,place){
  var pt=point(code);
  place=place||{label:pt?pt.name:'',lon:pt?pt.lon:0,lat:pt?pt.lat:0};
  if(summaryState.open&&summaryState.progress>0){summaryState.code=code;summaryState.place=place;summaryLayout(code,place);bakeFlatMap(code,place);return;}
  if(playback.active)stopPlayback(true);
  if(activeEvent||pinnedEvent)clearEvent();
  clearHover();hideHint();
  suppressHoverEvent=true;
  summaryState.open=true;summaryState.target=1;summaryState.code=code||null;summaryState.place=place;
  summaryState.progress=reduce?1:0;
  summaryState.startDir=camera?camera.position.clone().normalize():null;
  summaryState.startDist=camera?camera.position.length():countryDistance;
  summaryState.targetDir=latLon(place.lon,place.lat,1.009).normalize();
  summaryState.slerpQuat=null;
  if(camera&&summaryState.startDir){
    var qdot=Math.max(-1,Math.min(1,summaryState.startDir.dot(summaryState.targetDir)));
    if(qdot<.9999)summaryState.slerpQuat=new THREE.Quaternion().setFromUnitVectors(summaryState.startDir,summaryState.targetDir);
  }
  if(cameraTween)cameraTween=null;
  if(controls){controls.enabled=false;controls.autoRotate=false;}
  if(body.classList.contains('is-globe-mode')){body.classList.remove('is-globe-mode');if(globeToggle){globeToggle.textContent='专注地球';globeToggle.setAttribute('aria-pressed','false');}}
  body.classList.add('has-summary','is-summary-open');
  if(summaryDrawer)summaryDrawer.setAttribute('aria-hidden','false');
  summaryLayout(code,place);
  updateViewTarget();
  if(flatRoot)flatRoot.style.opacity='0';
  if(focusEl)focusEl.style.opacity='0';
  // 地图若命中 hover/focus 预烘焙则直接复用；否则在推近阶段（updateSummary p>=.12）再烘焙，避免点击瞬间掉帧
  if(reduce)updateSummary(performance.now(),16);
  var closeBtn=document.getElementById('story-dialog-close');if(closeBtn){try{closeBtn.focus({preventScroll:true});}catch(_){}}
}
function closeStoryDialog(instant){
  if(!summaryState.open&&summaryState.progress<=0)return;
  summaryState.open=false;summaryState.target=0;
  body.classList.remove('is-summary-open');
  if(summaryDrawer)summaryDrawer.setAttribute('aria-hidden','true');
  if(instant||reduce)finalizeSummary();
}
function openStoryDialog(link){
  if(!summaryDrawer||!link)return;
  var item=link.closest?link.closest('.headline'):null;if(!item)return;
  var country=item.closest?item.closest('.country'):null;
  var code=country?country.dataset.code:'';
  var countryNameEl=country?country.querySelector('.country-name h2'):null;
  var countryName=countryNameEl?countryNameEl.textContent.trim():code;
  var titleEl=item.querySelector('.headline-title');
  var originalEl=item.querySelector('.original');
  var summaryEl=item.querySelector('.summary');
  var rankEl=item.querySelector('.rank');
  var sourceLink=item.querySelector('a.source[href]');
  var metaBits=[];
  if(countryName)metaBits.push(countryName+(code?' '+code:''));
  if(rankEl&&rankEl.textContent.trim())metaBits.push('本国第 '+rankEl.textContent.trim()+' 条');
  item.querySelectorAll('.source-line span').forEach(function(el){var text=el.textContent.trim();if(text)metaBits.push(text.replace(/^·\s*/,''))});
  var eventId=item.dataset.event||'';
  if(eventId&&EVENTS[eventId]){
    var ev=EVENTS[eventId];
    metaBits.push((ev.count||(ev.codes&&ev.codes.length)||0)+' 国样本同报');
  }
  var kicker=(countryName?countryName+' · ':'')+'新闻摘要';
  $('#story-dialog-kicker').textContent=kicker;
  var primaryTitle=titleEl?titleEl.textContent.trim():'';
  $('#story-dialog-title').textContent=primaryTitle;
  var originalText=originalEl?originalEl.textContent.trim():'';
  var originalNode=$('#story-dialog-original');
  originalNode.textContent=originalText;originalNode.hidden=!originalText;
  var summaryText=summaryEl?summaryEl.textContent.trim():'';
  var summaryBox=$('#story-dialog-summary'),emptyNode=$('#story-dialog-empty');
  summaryBox.hidden=!summaryText;emptyNode.hidden=Boolean(summaryText);
  $('#story-dialog-summary-text').textContent=summaryText;
  var hasSource=Boolean(sourceLink&&/^https?:\/\//i.test(sourceLink.getAttribute('href')||''));
  emptyNode.textContent=hasSource?'这条标题暂无摘要，可查看事件档案或读原文。':'这条标题暂无摘要，可查看事件档案。';
  $('#story-dialog-meta').textContent=metaBits.join(' · ');
  var archive=$('#story-dialog-archive');
  var rankText=rankEl?rankEl.textContent.trim():'';
  archive.href=eventId?'event.html?e='+encodeURIComponent(eventId)+(code?'&back='+encodeURIComponent(code)+'&rank='+encodeURIComponent(rankText):''):'event.html';
  var sourceBtn=$('#story-dialog-source');
  if(sourceLink&&/^https?:\/\//i.test(sourceLink.getAttribute('href')||'')){sourceBtn.href=sourceLink.getAttribute('href');sourceBtn.hidden=false}else{sourceBtn.hidden=true;sourceBtn.removeAttribute('href')}
  if(playback.active)pausePlayback(true);
  summaryTrigger=link;
  openSummaryDrawer(code,headlinePlaceOf(item,code));
}

function bindSurface(){
  choices.forEach(function(a){a.addEventListener('click',function(event){event.preventDefault();selectCountry(a.dataset.code,true)})});
  if($('#brand'))$('#brand').addEventListener('click',function(event){event.preventDefault();worldView()});
  var originalToggle=$('#original-toggle');
  if(originalToggle)originalToggle.addEventListener('click',function(){body.classList.toggle('hide-original');var on=body.classList.contains('hide-original');originalToggle.textContent=on?'显示原文':'只看中文';originalToggle.setAttribute('aria-pressed',on?'true':'false');});
  if(worldViewButton)worldViewButton.addEventListener('click',worldView);
  if(globeToggle)globeToggle.addEventListener('click',toggleGlobeMode);
  if(playButton)playButton.addEventListener('click',startPlayback);
  if(playbackToggle)playbackToggle.addEventListener('click',function(){if(playback.paused)resumePlayback();else pausePlayback(false)});
  if($('#playback-prev'))$('#playback-prev').addEventListener('click',function(){enterPlaybackChapter(playback.index-1);if(!reduce)playback.paused=false;updatePlaybackToggle()});
  if($('#playback-next'))$('#playback-next').addEventListener('click',function(){enterPlaybackChapter(playback.index+1);if(!reduce)playback.paused=false;updatePlaybackToggle()});
  if($('#playback-close'))$('#playback-close').addEventListener('click',function(){stopPlayback(false)});
  if(summaryDrawer){
    if($('#story-dialog-close'))$('#story-dialog-close').addEventListener('click',function(){closeStoryDialog()});
    if($('#story-dialog-dismiss'))$('#story-dialog-dismiss').addEventListener('click',function(){closeStoryDialog()});
  }
  $$('.headline-link').forEach(function(link){
    if(link.dataset&&link.dataset.directLink)return;
    link.addEventListener('click',function(event){
      if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();markInteraction();hideHint();openStoryDialog(link);
    });
  });
  document.addEventListener('keydown',function(event){
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey)return;
    if(summaryState.open||summaryState.progress>0){if(event.key==='Escape'){event.preventDefault();closeStoryDialog()}return}
    var target=event.target;if(target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.isContentEditable))return;
    if(event.key==='Escape'){if(playback.active)stopPlayback(false);else if(body.classList.contains('is-globe-mode'))toggleGlobeMode();else if(pinnedEvent)clearEvent();else worldView();return}
    if(event.key==='['||event.key===']'){
      var order=choices.map(function(a){return a.dataset.code});
      var at=order.indexOf(activeCode);
      if(!order.length)return;
      event.preventDefault();markInteraction();hideHint();
      var next=at<0?order[event.key===']'?0:order.length-1]:order[(at+(event.key===']'?1:-1)+order.length)%order.length];
      selectCountry(next,true);
    }
  });
  window.addEventListener('hashchange',function(){
    var code=location.hash.replace('#','').toUpperCase();
    if(!code||!BY_CODE[code]){if(activeCode)worldView();return}
    if(code!==activeCode)selectCountry(code,true);
  });
  $$('.overview-event-link').forEach(function(btn){
    var id=btn.dataset.event;if(!EVENTS[id])return;
    btn.addEventListener('click',function(){markInteraction();hideHint();setEvent(id,true)});
    btn.addEventListener('mouseenter',function(){setEvent(id,false)});
    btn.addEventListener('mouseleave',function(){if(!btn.contains(document.activeElement))clearHoverEvent()});
    btn.addEventListener('focus',function(){setEvent(id,false)});
    btn.addEventListener('blur',function(){if(!btn.contains(document.activeElement))clearHoverEvent()});
  });
  $$('.overview-country').forEach(function(link){
    link.addEventListener('click',function(event){event.preventDefault();selectCountry(link.dataset.code,true)});
  });
  $$('.headline[data-event]').forEach(function(item){
    var id=item.dataset.event;if(!EVENTS[id])return;
    item.addEventListener('mouseenter',function(){setEvent(id,false)});
    item.addEventListener('mouseleave',function(){if(!item.contains(document.activeElement))clearHoverEvent()});
    item.addEventListener('focusin',function(){setEvent(id,false)});
    item.addEventListener('focusout',function(){if(!item.contains(document.activeElement))clearHoverEvent()});
  });
  $$('.related').forEach(function(button){button.addEventListener('click',function(){setEvent(button.dataset.event,true)})});
  $$('.headline').forEach(function(item){
    item.addEventListener('mouseenter',function(){prebakeHeadline(item);});
    item.addEventListener('focusin',function(){prebakeHeadline(item);});
  });
  if(storyPanel)storyPanel.addEventListener('scroll',function(){if(!pinnedEvent)clearHoverEvent();hideHint();},{passive:true});
  window.addEventListener('resize',onResize);
  window.addEventListener('blur',function(){if(!pinnedEvent)clearHoverEvent();});
  document.addEventListener('pointerleave',function(){if(!pinnedEvent)clearHoverEvent();clearHover();},{passive:true});
  document.addEventListener('pointerdown',function(){if(sceneAvailable)hideHint()},{passive:true});
  setTimeout(function(){if(document.fonts&&document.fonts.ready)document.fonts.ready.then(measureUi)},0);
}

function resumeSummaryFromUrl(){
  var params;
  try{params=new URLSearchParams(location.search)}catch(err){return}
  var code=(params.get('summary')||'').toUpperCase();
  if(!code||!BY_CODE[code])return;
  var rank=params.get('rank')||'';
  if(activeCode!==code)selectCountry(code,true);
  var sel='.country[data-code="'+code+'"] .headline'+(rank?'[data-rank="'+rank+'"]':'')+' .headline-link';
  var link=document.querySelector(sel);
  if(!link&&rank)link=document.querySelector('.country[data-code="'+code+'"] .headline .headline-link');
  if(link)setTimeout(function(){if(!summaryState.open)openStoryDialog(link)},380);
  try{history.replaceState(null,'',location.pathname+(location.hash||('#'+code)))}catch(err){}
}
function initialize(){
  createLabels();createSummaryDom();bindSurface();
  if(activeCode){
    body.classList.remove('is-world-view');
    swapCountry(activeCode,false,true);
  }else{
    showWorldOverview();
  }
  if(typeof THREE==='undefined'){failScene('三维地球脚本未能加载，仍可通过国家列表阅读。')}
  else{try{initScene()}catch(error){console.error(error);failScene('当前浏览器无法显示三维地球，请通过国家列表阅读。')}}
  if(!sceneAvailable&&!body.classList.contains('is-ready'))body.classList.add('is-ready');
  measureUi();
  resumeSummaryFromUrl();
}
initialize();
})();
