(function(){
'use strict';
var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var body=document.body;
var articles=$$('.country'),choices=$$('.country-choice');
var storyPanel=$('.story-panel'),countryIndex=$('.country-index'),labelLayer=$('#globe-labels');
var hoverLabel=$('#hover-label'),eventSummary=$('#event-summary'),locationReadout=$('#location-readout');
var worldViewButton=$('#world-view'),hint=$('#gesture-hint'),globeToggle=$('#globe-toggle');
var storyDialog=$('#story-dialog');
var playButton=$('#play-snapshot'),playbackBar=$('#playback'),playbackTitle=$('#playback-title'),playbackKicker=$('#playback-kicker'),playbackToggle=$('#playback-toggle'),playbackChapters=$('#playback-chapters');
var POINTS_DATA=(typeof POINTS!=='undefined'&&POINTS)?POINTS:[];
var EVENTS=(typeof EVENT_LINKS!=='undefined'&&EVENT_LINKS)?EVENT_LINKS:{};
var COUNTS=(typeof COUNTRY_COUNTS!=='undefined'&&COUNTRY_COUNTS)?COUNTRY_COUNTS:{};
var ARCS=(typeof COUNTRY_ARCS!=='undefined'&&COUNTRY_ARCS)?COUNTRY_ARCS:{arcs:[]};
var SNAPSHOT=(typeof SNAPSHOT_SLOT!=='undefined'&&SNAPSHOT_SLOT)?SNAPSHOT_SLOT:'';
var COUNTRY_TOTAL=(typeof VALID_COUNTRIES!=='undefined')?VALID_COUNTRIES:POINTS_DATA.length;
var REGIONS={US:['americas','#55A7FF'],CA:['americas','#55A7FF'],MX:['americas','#55A7FF'],BR:['americas','#55A7FF'],GB:['europe','#B69CFF'],DE:['europe','#B69CFF'],FR:['europe','#B69CFF'],IT:['europe','#B69CFF'],ES:['europe','#B69CFF'],JP:['asia','#FFC35A'],KR:['asia','#FFC35A'],IN:['asia','#FFC35A'],ID:['asia','#FFC35A'],AU:['oceania','#42D6C5'],ZA:['africa','#E8A754']};
var BY_CODE={};POINTS_DATA.forEach(function(p){BY_CODE[p.code]=p});
var hashCode=location.hash.replace('#','').toUpperCase();
var activeCode=BY_CODE[hashCode]?hashCode:null;
var activeEvent=null,pinnedEvent=null,selectionToken=0,hovered=null,cameraTween=null,lastPointer={x:0,y:0,moved:0};
var playback={active:false,paused:false,manual:false,index:0,events:[],stops:[],nextAt:0,remaining:9000,duration:9000};
var eventView=null,eventShotCache={};
var scene=null,camera=null,renderer=null,controls=null,loader=null,manager=null,raycaster=null,pointer=null;
var scheduleUpgrade=null;
var earth=null,cloudMesh=null,atmosphere=null,atmosphereGlow=null,galaxy=null,stars=null,starMat=null,borderLines=null,borderMat=null,arcGroup=null,rippleMap=null;
var markerMeshes=[],hitMeshes=[],ripples=[];
var sceneAvailable=false,sceneStarted=false,sceneFailed=false,hasGeo=true;
var ui={panel:null,nav:null,topbar:null,location:null,summary:null};
var labelLayerReady=false;
var lastInteraction=performance.now();
var lastNow=0,viewOffsetX=0,viewOffsetY=0,viewOffsetTargetX=0,viewOffsetTargetY=0,viewApplied=false;
var worldDistance=3.4,countryDistance=2.42;
var sunDirection=null;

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
  if(ui.panel&&r.right>ui.panel.left-12)return true;
  if(ui.location&&rectsOverlap(r,ui.location))return true;
  if(ui.summary&&rectsOverlap(r,ui.summary))return true;
  return false;
}
function updateLabels(){
  if(!sceneAvailable||!labelLayer)return;
  var mobile=window.innerWidth<=760,globeMode=body.classList.contains('is-globe-mode');
  if(mobile&&!globeMode){POINTS_DATA.forEach(function(p){if(p.label)hideLabel(p.label)});return}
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
    var v=p.marker.position.clone().project(camera);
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
    el.style.transform='translate3d('+item.x.toFixed(1)+'px,'+item.y.toFixed(1)+'px,0) translate(-50%,-140%)';
  });
  POINTS_DATA.forEach(function(p){if(p.label&&!p.label._want)hideLabel(p.label)});
}

function front(p){return p.marker.position.clone().normalize().dot(camera.position.clone().normalize())>.06}

function ringTexture(){
  var c=document.createElement('canvas');c.width=c.height=96;var x=c.getContext('2d');x.translate(48,48);x.strokeStyle='#fff';x.lineWidth=5;x.lineCap='round';
  for(var i=0;i<12;i++){x.beginPath();x.arc(0,0,31,i*Math.PI/6,i*Math.PI/6+Math.PI/9);x.stroke()}
  return new THREE.CanvasTexture(c)
}
function haloTexture(){
  var c=document.createElement('canvas');c.width=c.height=96;var x=c.getContext('2d'),g=x.createRadialGradient(48,48,0,48,48,48);
  g.addColorStop(0,'rgba(255,255,255,.82)');g.addColorStop(.22,'rgba(255,255,255,.28)');g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g;x.fillRect(0,0,96,96);return new THREE.CanvasTexture(c)
}
function rippleTexture(){
  var c=document.createElement('canvas');c.width=c.height=128;var x=c.getContext('2d');x.translate(64,64);x.strokeStyle='rgba(255,255,255,.95)';x.lineWidth=4;x.beginPath();x.arc(0,0,50,0,Math.PI*2);x.stroke();x.globalAlpha=.35;x.lineWidth=12;x.beginPath();x.arc(0,0,50,0,Math.PI*2);x.stroke();return new THREE.CanvasTexture(c)
}
function spawnRipple(p){
  if(reduce||!sceneAvailable||!rippleMap||!p||!p.v)return;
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

function updateMarkers(now){
  if(!sceneAvailable||!camera)return;
  var pixelScale=2*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight);
  var world=!activeCode;
  POINTS_DATA.forEach(function(p){
    if(!p.marker)return;
    var active=p.code===activeCode;
    var related=activeEvent&&EVENTS[activeEvent]&&EVENTS[activeEvent].codes.indexOf(p.code)!==-1;
    var hot=p===hovered;
    var accent=(REGIONS[p.code]||[])[1]||'#8FC7FF';
    var visible=front(p)&&(active||related||hot||world);
    var decorated=active||related||hot;
    p.ring.visible=visible&&decorated;p.halo.visible=visible&&decorated;p.marker.visible=visible;
    p.marker.material.color.set(active?accent:(related?'#E8B34B':(hot?'#F3F6F8':'#EEF6FF')));
    p.ring.material.color.set(active?accent:(related?'#E8B34B':'#EEF6FF'));
    p.halo.material.color.set(active?accent:(related?'#E8B34B':'#EEF6FF'));
    var distance=camera.position.distanceTo(p.marker.position),worldPixel=distance*pixelScale;
    var corePx=active?1.0:(hot?.85:(related?.75:(world?.32:.6)));
    var target=worldPixel*corePx/.008;
    var k=reduce?1:.18;
    p.marker.scale.lerp(new THREE.Vector3(target,target,target),k);
    var ringPx=active?28:(hot?24:20),pulse=active&&!reduce?1+.06*Math.sin((now||0)/470):1;
    var ringScale=worldPixel*ringPx*pulse;
    p.ring.scale.set(ringScale,ringScale,1);
    p.ring.material.rotation=active&&!reduce?(now||0)*.00035:0;
    p.ring.material.opacity=active?.95:.78;
    var haloScale=worldPixel*(active?60:(hot?44:(world?24:36)));
    p.halo.scale.set(haloScale,haloScale,1);
    p.halo.material.opacity=active?.3:(related?.24:(world?.1:.17));
  });
}

function clearArcs(){
  if(!arcGroup)return;
  arcGroup.children.slice().forEach(function(obj){arcGroup.remove(obj);if(obj.geometry)obj.geometry.dispose();if(obj.material)obj.material.dispose()});
}
function makeEventCurve(a,b){
  var start=a.clone().normalize(),end=b.clone().normalize();
  var omega=Math.acos(Math.max(-1,Math.min(1,start.dot(end)))),sinOmega=Math.sin(omega);
  var height=.055+omega*.18;
  return{getPoint:function(t){
    var dir;
    if(omega<.0001)dir=start.clone();
    else if(Math.abs(sinOmega)<.0001){
      var up=Math.abs(start.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0);
      var axis=new THREE.Vector3().crossVectors(start,up).normalize();
      dir=start.clone().applyAxisAngle(axis,omega*t);
    }else{
      dir=start.clone().multiplyScalar(Math.sin((1-t)*omega)/sinOmega).add(end.clone().multiplyScalar(Math.sin(t*omega)/sinOmega)).normalize();
    }
    return dir.multiplyScalar(1.012+Math.sin(Math.PI*t)*height);
  }};
}
function buildArcs(id){
  clearArcs();if(!id||!EVENTS[id])return;
  var codes=(EVENTS[id].codes||[]).filter(function(code){return !!BY_CODE[code]&&BY_CODE[code].v});
  if(codes.length<2)return;
  var anchor=BY_CODE[codes[0]];
  var a=anchor.v.clone().normalize().multiplyScalar(1.012);
  var born=performance.now()+(cameraTween?Math.min(650,cameraTween.duration*.45):0);
  for(var j=1;j<Math.min(codes.length,8);j++){
    var target=BY_CODE[codes[j]];if(!target)continue;
    var b=target.v.clone().normalize().multiplyScalar(1.012);
    var curve=makeEventCurve(a,b),points=[];
    for(var i=0;i<=72;i++)points.push(curve.getPoint(i/72));
    var geometry=new THREE.BufferGeometry().setFromPoints(points);
    var material=new THREE.LineBasicMaterial({color:0xE8B34B,transparent:true,opacity:.86,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending});
    var line=new THREE.Line(geometry,material);
    line.userData={born:born+j*90,curve:curve,pulses:[]};
    line.renderOrder=4;
    geometry.setDrawRange(0,reduce?73:0);
    arcGroup.add(line);
    if(!reduce){
      for(var k=0;k<2;k++){
        var pulse=new THREE.Mesh(new THREE.SphereGeometry(.007,8,8),new THREE.MeshBasicMaterial({color:0xE8B34B,depthWrite:false,toneMapped:false}));
        pulse.userData.offset=j*.17+k*.5;pulse.renderOrder=5;arcGroup.add(pulse);line.userData.pulses.push(pulse);
      }
    }
  }
}
function updateArcs(now){
  if(!arcGroup)return;
  var pixelScale=2*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight);
  arcGroup.children.forEach(function(obj){
    if(obj.type!=='Line')return;
    var t=reduce?1:Math.max(0,Math.min(1,(now-obj.userData.born)/620));
    var progress=reduce?1:1-Math.pow(1-t,3);
    obj.geometry.setDrawRange(0,Math.max(2,Math.floor(progress*73)));
    if(obj.userData.pulses){
      obj.userData.pulses.forEach(function(pulse){
        var p=progress?((now/1800+pulse.userData.offset)%1):0;
        pulse.position.copy(obj.userData.curve.getPoint(p));
        var d=camera.position.distanceTo(pulse.position),s=d*pixelScale*5.5/.014;
        pulse.scale.set(s,s,s);pulse.visible=progress===1;
      });
    }
  });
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
      count.appendChild(document.createTextNode((event.count||(event.codes||[]).length)+' 国样本同报：'));
      var codes=(event.codes||[]).slice();codes.forEach(function(code,index){
        var p=BY_CODE[code];if(!p)return;
        if(index)count.appendChild(document.createTextNode('、'));
        var btn=document.createElement('button');btn.type='button';btn.className='event-country';btn.textContent=p.name;
        btn.addEventListener('click',function(ev){ev.stopPropagation();var id=activeEvent;selectCountry(code,true,true);if(id)pinEvent(id)});
        count.appendChild(btn);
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
  if(playback.active)stopPlayback(true);
  body.classList.remove('is-world-view');
  swapCountry(code,keepEvent,false);
  if(sceneAvailable)body.classList.toggle('is-zoomed',zoom!==false);
  if(sceneAvailable&&sceneStarted)flyTo(code,zoom===false);
  spawnRipple(point(code));
}
function worldView(){
  if(playback.active)stopPlayback(true);
  clearHover();
  showWorldOverview();
  if(sceneAvailable&&sceneStarted)flyTo(null,true);
}
function toggleGlobeMode(){
  if(!sceneAvailable||!globeToggle)return;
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
  return{codes:codes.slice(),dir:best,distance:Math.max(3.05,Math.min(5.35,1/Math.cos(fit))),angle:bestAngle};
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
  var distances=[];[shot.distance,3.4,3.8,4.2,4.6,5.0,5.55].forEach(function(d){if(distances.indexOf(d)===-1)distances.push(d)});distances.sort(function(a,b){return a-b});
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,lowPower?1.5:2));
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
  controls.minDistance=1.95;controls.maxDistance=5.6;controls.minPolarAngle=.12;controls.maxPolarAngle=Math.PI-.12;controls.autoRotate=false;
  raycaster=new THREE.Raycaster();pointer=new THREE.Vector2();
  var maxAniso=Math.min(16,renderer.capabilities.getMaxAnisotropy());
  function configureTexture(t,srgb){if(srgb)t.encoding=THREE.sRGBEncoding;t.anisotropy=maxAniso;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;return t}
  function texture(name,srgb){return configureTexture(loader.load(texBase+name),srgb)}
  manager=new THREE.LoadingManager();loader=new THREE.TextureLoader(manager);
  var assetFailed=false;
  manager.onLoad=function(){if(!sceneStarted)startScene()};
  manager.onError=function(url){assetFailed=true;sceneFailed=true;var status=$('#gesture-hint');if(status){status.textContent='部分地表素材未能加载，仍可拖动并阅读';status.classList.remove('is-hidden')}if(!sceneStarted)setTimeout(startScene,160)};

  var day=texture('earth-day-'+tier+'.jpg',true),night=texture('earth-night-'+tier+'.jpg',true),normal=texture('earth-normal-'+tier+'.jpg'),specular=texture('earth-specular-'+tier+'.jpg'),clouds=texture('earth-clouds-'+tier+'.jpg'),galaxyTex=texture('galaxy-'+tier+'.jpg',true);
  scheduleUpgrade=(lite||reduce||assetFailed)?null:function(){
    if(assetFailed||!earth||!earth.material)return;
    var up=new THREE.TextureLoader();
    function upgrade(name,srgb,apply){up.load(texBase+name,function(t){if(!sceneAvailable||assetFailed)return;configureTexture(t,srgb);apply(t)})}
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
    uniform sampler2D dayMap;uniform sampler2D nightMap;uniform sampler2D normalMap;uniform sampler2D specMap;uniform sampler2D cloudMap;uniform vec3 sunDir;
    uniform float nightBoost;uniform float normalStrength;
    varying vec2 vUv;varying vec3 vNormalW;varying vec3 vPosW;
    vec3 toLinear(vec3 c){return pow(c,vec3(2.2));}
    vec3 toSrgb(vec3 c){return pow(c,vec3(1.0/2.2));}
    vec3 aces(vec3 x){const float a=2.51;const float b=0.03;const float c=2.43;const float d=0.59;const float e=0.14;return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.0,1.0);}
    void main(){
      vec3 N=normalize(vNormalW);vec3 V=normalize(cameraPosition-vPosW);
      vec3 up=abs(N.y)<0.999?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0);
      vec3 T=normalize(cross(up,N));vec3 B=normalize(cross(N,T));
      vec3 nt=texture2D(normalMap,vUv).rgb*2.0-1.0;nt.xy*=normalStrength;nt=normalize(nt);
      vec3 Nn=normalize(T*nt.x+B*nt.y+N*nt.z);
      float ndl=max(dot(Nn,sunDir),0.0);
      float day= smoothstep(-0.14,0.2,dot(N,sunDir));
      float np=dot(Nn,sunDir);
      float diffuse=max(np,0.0);
      vec3 albedo=toLinear(texture2D(dayMap,vUv).rgb);
      vec3 night=toLinear(texture2D(nightMap,vUv).rgb);
      vec3 nightSoft=(texture2D(nightMap,vUv+vec2(0.0007,0.0)).rgb+texture2D(nightMap,vUv-vec2(0.0007,0.0)).rgb+texture2D(nightMap,vUv+vec2(0.0,0.0007)).rgb+texture2D(nightMap,vUv-vec2(0.0,0.0007)).rgb)*0.25;
      vec3 lights=pow(night,vec3(1.08))*vec3(1.0,0.84,0.62)*nightBoost*(1.0-day);
      lights+=pow(nightSoft,vec3(1.2))*vec3(0.72,0.78,0.9)*nightBoost*0.24*(1.0-day);
      float cloud=smoothstep(0.12,0.72,texture2D(cloudMap,vUv+vec2(0.0015,0.0)).r);
      float cloudShadow=1.0-cloud*0.18*day;
      vec3 lit=albedo*(0.035+diffuse*1.13)*cloudShadow;
      lit+=albedo*vec3(0.018,0.027,0.045);
      vec3 color=lit*day+lights+albedo*vec3(0.055,0.07,0.095)*(1.0-day);
      vec3 H=normalize(sunDir+V);
      float spec=pow(max(dot(Nn,H),0.0),72.0)*texture2D(specMap,vUv).r;
      color+=vec3(0.55,0.72,0.95)*spec*1.08*day;
      float rim=pow(1.0-max(dot(N,V),0.0),3.0);
      float rimLight=smoothstep(-0.45,0.45,dot(N,sunDir));
      color+=vec3(0.09,0.24,0.58)*rim*rimLight*0.55;
      float twilight=smoothstep(-0.22,0.08,dot(N,sunDir))*(1.0-smoothstep(0.05,0.5,dot(N,sunDir)));
      color+=vec3(0.72,0.28,0.08)*twilight*0.12;
      color=aces(color*1.12);
      gl_FragColor=vec4(toSrgb(color),1.0);
    }
  `;
  earth=new THREE.Mesh(new THREE.SphereGeometry(1,lowPower?128:192,lowPower?96:128),new THREE.ShaderMaterial({uniforms:{dayMap:{value:day},nightMap:{value:night},normalMap:{value:normal},specMap:{value:specular},cloudMap:{value:clouds},sunDir:{value:sunDirection},nightBoost:{value:1.25},normalStrength:{value:2.0}},vertexShader:earthVert,fragmentShader:earthFrag}));
  scene.add(earth);

  var cloudVert=`
    varying vec2 vUv;varying vec3 vNormalW;
    void main(){vUv=uv;vNormalW=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
  `;
  var cloudFrag=`
    uniform sampler2D cloudMap;uniform vec3 sunDir;
    varying vec2 vUv;varying vec3 vNormalW;
    void main(){
      float c=texture2D(cloudMap,vUv).r;
      float a=smoothstep(0.08,0.68,c)*0.58;
      float light=smoothstep(-0.25,0.32,dot(normalize(vNormalW),sunDir));
      vec3 col=mix(vec3(0.022,0.038,0.065),vec3(0.82,0.89,1.0),light);
      gl_FragColor=vec4(col,a);
    }
  `;
  cloudMesh=new THREE.Mesh(new THREE.SphereGeometry(1.006,lowPower?96:192,lowPower?64:128),new THREE.ShaderMaterial({uniforms:{cloudMap:{value:clouds},sunDir:{value:sunDirection}},vertexShader:cloudVert,fragmentShader:cloudFrag,transparent:true,depthWrite:false}));
  cloudMesh.renderOrder=2;scene.add(cloudMesh);

  var atmoVert=`
    varying vec3 vN;varying vec3 vP;
    void main(){vN=normalize(mat3(modelMatrix)*normal);vec4 wp=modelMatrix*vec4(position,1.0);vP=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}
  `;
  var atmoFrag=`
    uniform vec3 sunDir;uniform float strength;
    varying vec3 vN;varying vec3 vP;
    void main(){
      vec3 N=normalize(vN);vec3 V=normalize(cameraPosition-vP);
      float fres=pow(clamp(1.0-abs(dot(N,V)),0.0,1.0),3.0);
      float sun=smoothstep(-0.45,0.55,dot(N,sunDir));
      vec3 col=mix(vec3(0.07,0.16,0.42),vec3(0.34,0.61,1.0),sun);
      gl_FragColor=vec4(col*fres*(0.13+sun*1.15)*strength,1.0);
    }
  `;
  function makeAtmosphere(radius,strength){return new THREE.Mesh(new THREE.SphereGeometry(radius,lowPower?64:96,lowPower?48:64),new THREE.ShaderMaterial({uniforms:{sunDir:{value:sunDirection},strength:{value:strength}},vertexShader:atmoVert,fragmentShader:atmoFrag,side:THREE.BackSide,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false}))}
  atmosphere=makeAtmosphere(1.035,1.0);atmosphere.renderOrder=3;scene.add(atmosphere);
  atmosphereGlow=makeAtmosphere(1.11,.3);atmosphereGlow.renderOrder=3;scene.add(atmosphereGlow);

  galaxy=new THREE.Mesh(new THREE.SphereGeometry(80,64,32),new THREE.MeshBasicMaterial({map:galaxyTex,color:0x1f2733,side:THREE.BackSide,depthWrite:false,toneMapped:false}));
  galaxy.renderOrder=-2;scene.add(galaxy);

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
  POINTS_DATA.forEach(function(p){
    p.v=latLon(p.lon,p.lat,1.009);
    var material=new THREE.MeshBasicMaterial({color:0xeef6ff,toneMapped:false});
    var marker=new THREE.Mesh(new THREE.SphereGeometry(.008,12,12),material);marker.position.copy(p.v);marker.userData={code:p.code};scene.add(marker);
    var ring=new THREE.Sprite(new THREE.SpriteMaterial({map:ringMap,color:0x8fc7ff,transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));ring.position.copy(p.v);ring.visible=false;scene.add(ring);
    var halo=new THREE.Sprite(new THREE.SpriteMaterial({map:haloMap,color:0x8fc7ff,transparent:true,opacity:.35,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));halo.position.copy(p.v);halo.visible=false;scene.add(halo);
    var hit=new THREE.Mesh(new THREE.SphereGeometry(.044,8,8),new THREE.MeshBasicMaterial({visible:false}));hit.position.copy(p.v);hit.userData={code:p.code};scene.add(hit);
    p.marker=marker;p.ring=ring;p.halo=halo;p.hit=hit;markerMeshes.push(marker);hitMeshes.push(hit);
  });

  arcGroup=new THREE.Group();scene.add(arcGroup);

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
    var hit=hitTest(event);if(hovered!==hit){hovered=hit;updateMarkers(performance.now())}
    canvas.style.cursor=hit?'pointer':'grab';
    if(hoverLabel){if(hit){hoverLabel.textContent=hit.name+' · '+(COUNTS[hit.code]||0)+' 条头条';var x=Math.min(event.clientX+16,window.innerWidth-170),y=Math.min(event.clientY+16,window.innerHeight-46);hoverLabel.style.left=Math.max(8,x)+'px';hoverLabel.style.top=Math.max(8,y)+'px';hoverLabel.classList.add('is-visible')}else hoverLabel.classList.remove('is-visible')}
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
  if(!renderer||!camera)return null;
  var rect=renderer.domElement.getBoundingClientRect();
  pointer.x=((event.clientX-rect.left)/rect.width)*2-1;
  pointer.y=-((event.clientY-rect.top)/rect.height)*2+1;
  raycaster.setFromCamera(pointer,camera);
  var hits=raycaster.intersectObjects(hitMeshes,false);
  for(var i=0;i<hits.length;i++){var p=BY_CODE[hits[i].object.userData.code];if(p&&front(p))return p}
  return null;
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
  if(scheduleUpgrade)setTimeout(scheduleUpgrade,1400);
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
  if(sceneAvailable&&renderer&&camera){
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,window.innerWidth<=760?1.5:2));renderer.setSize(innerWidth,innerHeight);
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  }
  moveNavCursor();measureUi();eventShotCache={};
  if(pinnedEvent&&eventView)frameEvent(eventView.id,eventView.index);
}

function animate(now){
  requestAnimationFrame(animate);
  if(document.hidden){lastNow=now;return}
  var dt=lastNow?Math.min(.05,(now-lastNow)/1000):0;lastNow=now;
  var near=camera.position.length()<2.65;
  controls.autoRotate=!reduce&&!cameraTween&&!body.classList.contains('is-zoomed')&&!near&&!hovered&&!activeEvent&&(now-lastInteraction>3200);
  controls.autoRotateSpeed=.28;
  controls.update();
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
    if(cloudMesh)cloudMesh.rotation.y+=dt*.005;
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
  renderer.render(scene,camera);
}


function closeStoryDialog(){
  if(!storyDialog||!storyDialog.open)return;
  if(typeof storyDialog.close==='function')storyDialog.close();else storyDialog.removeAttribute('open');
}
function openStoryDialog(link){
  if(!storyDialog||!link)return;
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
  $('#story-dialog-title').textContent=titleEl?titleEl.textContent.trim():'';
  var originalText=originalEl?originalEl.textContent.trim():'';
  if(!originalText&&titleEl&&titleEl.dataset&&titleEl.dataset.orig&&titleEl.dataset.orig!==titleEl.textContent.trim())originalText=titleEl.dataset.orig;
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
  archive.href=eventId?'event.html?e='+encodeURIComponent(eventId):'event.html';
  var sourceBtn=$('#story-dialog-source');
  if(sourceLink&&/^https?:\/\//i.test(sourceLink.getAttribute('href')||'')){sourceBtn.href=sourceLink.getAttribute('href');sourceBtn.hidden=false}else{sourceBtn.hidden=true;sourceBtn.removeAttribute('href')}
  if(playback.active)pausePlayback(true);
  if(typeof storyDialog.showModal==='function'){if(!storyDialog.open)storyDialog.showModal()}else storyDialog.setAttribute('open','')
}

function bindSurface(){
  choices.forEach(function(a){a.addEventListener('click',function(event){event.preventDefault();selectCountry(a.dataset.code,true)})});
  if($('#brand'))$('#brand').addEventListener('click',function(event){event.preventDefault();worldView()});
  if(worldViewButton)worldViewButton.addEventListener('click',worldView);
  if(globeToggle)globeToggle.addEventListener('click',toggleGlobeMode);
  if(playButton)playButton.addEventListener('click',startPlayback);
  if(playbackToggle)playbackToggle.addEventListener('click',function(){if(playback.paused)resumePlayback();else pausePlayback(false)});
  if($('#playback-prev'))$('#playback-prev').addEventListener('click',function(){enterPlaybackChapter(playback.index-1);if(!reduce)playback.paused=false;updatePlaybackToggle()});
  if($('#playback-next'))$('#playback-next').addEventListener('click',function(){enterPlaybackChapter(playback.index+1);if(!reduce)playback.paused=false;updatePlaybackToggle()});
  if($('#playback-close'))$('#playback-close').addEventListener('click',function(){stopPlayback(false)});
  if(storyDialog){
    if($('#story-dialog-close'))$('#story-dialog-close').addEventListener('click',closeStoryDialog);
    if($('#story-dialog-dismiss'))$('#story-dialog-dismiss').addEventListener('click',closeStoryDialog);
    storyDialog.addEventListener('click',function(event){
      if(event.target!==storyDialog)return;
      var rect=storyDialog.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeStoryDialog();
    });
  }
  $$('.headline-link').forEach(function(link){
    link.addEventListener('click',function(event){
      if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();markInteraction();hideHint();openStoryDialog(link);
    });
  });
  document.addEventListener('keydown',function(event){
    if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey)return;
    if(storyDialog&&storyDialog.open){if(event.key==='Escape'){event.preventDefault();closeStoryDialog()}return}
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
  var language=document.getElementById('language');
  if(language){var showingZh=true;language.addEventListener('click',function(){showingZh=!showingZh;closeStoryDialog();$$('.headline-title[data-zh],.overview-country-title[data-zh]').forEach(function(el){el.textContent=showingZh?el.dataset.zh:el.dataset.orig;el.setAttribute('lang',showingZh?'zh-CN':(el.dataset.lang||''))});language.textContent=showingZh?'译文':'原文';language.setAttribute('aria-pressed',String(showingZh))})}
  if(storyPanel)storyPanel.addEventListener('scroll',hideHint,{passive:true});
  window.addEventListener('resize',onResize);
  document.addEventListener('pointerdown',function(){if(sceneAvailable)hideHint()},{passive:true});
  setTimeout(function(){if(document.fonts&&document.fonts.ready)document.fonts.ready.then(measureUi)},0);
}

function initialize(){
  createLabels();bindSurface();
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
}
initialize();
})();
