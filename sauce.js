(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (selector) => [...document.querySelectorAll(selector)];
  const root = document.documentElement;
  const audio = $('audio'), video = $('film'), play = $('playSound'), seek = $('seek');
  const liquids = el('[data-fl]'), clips = el('[data-take]');
  const tracks = [
    { id: 'capillary-i', name: 'Capillary I', duration: 28.8 },
    { id: 'capillary-ii', name: 'Capillary II', duration: 31.9 },
    { id: 'meniscus', name: 'Meniscus', duration: 16.867 }
  ];
  const films = [{id:'dry-vs-wet', name:'Dry vs Wet on Capillary II'}, ...tracks];
  const comparisonCaptions = video.querySelector('track');
  const presets = [
    [70, 1, 22, 54, 192],
    [82, 1.28, 8, 29, 210],
    [56, .64, 34, 86, 24],
    [76, .89, 67, 72, 83]
  ];
  const params = [
    ['flow','Flow',0,100,1], ['speed','Speed',.1,3,.01], ['air','Air',0,100,1],
    ['viscosity','Viscosity',0,100,1], ['hue','Colour',0,360,1]
  ];
  let tape;
  const state = {fluid:0, wet:false, prism:false, wave:new Float32Array(128),left:0,right:0,bass:0,mid:0,high:0,hit:0};
  const paint = window.createGlass($('glass'));
  const waveform = $('wave'), pen = waveform.getContext('2d');
  const clamp = x => Math.max(0, Math.min(1, x));
  const symbol = (b, name) => b.querySelector('use').setAttribute('href', '#'+name);
  const label = (b, s) => {b.setAttribute('aria-label',s); b.title=s;};
  const status = (s='') => {$('status').textContent=s; $('status').hidden=!s;};
  function stamp(seconds) {
    const n = Math.round(seconds);
    return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  }
  let index=0, filmIndex=0, local=null, scrubbing=false, anim=0, lastFrame=0;
  let peaks=window.SAUCE_WAVES[tracks[0].id];
  const track=()=>index<0?local:tracks[index];
  const duration=()=>Number.isFinite(audio.duration) && audio.duration>0 ? audio.duration : track().duration;

  // A fixed waveform per recording. Only the playhead moves.
  function timeline() {
    const length=duration(), seconds=scrubbing?Number(seek.value):audio.currentTime;
    seek.max=length||1;
    if(!scrubbing) seek.value=seconds;
    const value=stamp(seconds), total=stamp(length);
    $('elapsed').textContent=value;
    $('duration').textContent=length?total:'—';
    seek.setAttribute('aria-valuetext',value+' of '+total);
    const w=waveform.clientWidth, h=waveform.clientHeight;
    if(w<1 || !h) return;
    const scale=Math.min(2,window.devicePixelRatio || 1);
    if(waveform.width!==w*scale || waveform.height!==h*scale) {
      waveform.width=Math.round(w*scale); waveform.height=Math.round(h*scale);
    }
    pen.setTransform(scale,0,0,scale,0,0);
    pen.clearRect(0,0,w,h);
    const progress=length?clamp(seconds/length):0, count=Math.min(240,Math.floor(w/4));
    const dx=w/count;
    const meter=getComputedStyle(root).getPropertyValue('--meter');
    const ink=getComputedStyle(root).getPropertyValue('--accent');
    for(let i=0;i<count;i++) {
      const first=Math.floor(i*240/count), end=Math.floor((i+1)*240/count);
      const amp=peaks?Math.max(...peaks.slice(first,end)):0;
      const x=(i+.5)*dx, half=Math.max(1.2,Math.pow(amp,.76)*h*.47);
      pen.fillStyle=x<=progress*w?ink:meter;
      pen.fillRect(x-1,h/2-half,Math.max(1.8,dx*.48),half*2);
    }
    pen.fillStyle=ink;
    pen.fillRect(Math.min(w-2,w*progress),0,2,h);
  }
  function appearance(light) {
    root.classList.toggle('light',light);
    symbol($('theme'),light?'moon':'sun');
    label($('theme'),light?'Use dark theme':'Use light theme');
    document.querySelector('meta[name=theme-color]').content=light?'#eff1f1':'#090c10';
    timeline();
  }
  let savedTheme;
  try {savedTheme=localStorage.getItem('sauce-theme');} catch {}
  appearance(savedTheme==='light');
  $('theme').onclick=()=>{
    const light=!root.classList.contains('light');
    appearance(light);
    try {localStorage.setItem('sauce-theme',light?'light':'dark');} catch {}
  };

  function updateGlass() {
    const hue=state.hue;
    const tint='hsl('+hue+' '+(state.fluid===1?'35% 82%':'87% 65%')+')';
    $('playground').style.setProperty('--spark',tint);
    liquids.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===state.fluid)));
    $('prism').setAttribute('aria-checked',String(state.prism));
    $('wet').setAttribute('aria-checked',String(state.wet));
    el('.wetbar')[0].hidden=!state.wet;
    $('drag').value=state.viscosity;
    el('.wetbar output')[0].textContent=state.viscosity+'%';
    if(tape)tape.update(state);
    paint(state,0);
  }
  $('wet').onclick=()=>{state.wet=!state.wet;updateGlass();};
  $('drag').oninput=e=>{state.viscosity=Number(e.target.value);sliders[3]();updateGlass();};
  const sliders=params.map(([key,title,min,max,step])=>{
    const row=document.createElement('label');
    const input=document.createElement('input'),out=document.createElement('output');
    input.type='range';input.min=min;input.max=max;input.step=step;input.name=key;
    input.setAttribute('aria-label',title);
    row.append(title,input,out);$('ranges').append(row);
    function show(){
      input.value=state[key];
      out.textContent=key==='speed'?state[key].toFixed(2)+'×':state[key]+(key==='hue'?'°':'%');
      input.setAttribute('aria-valuetext',out.textContent);
    }
    input.oninput=()=>{state[key]=Number(input.value);show();updateGlass();};
    return show;
  });
  function selectFluid(i) {
    state.fluid=i;
    params.forEach(([key],j)=>{state[key]=presets[i][j];sliders[j]();});
    updateGlass();
  }
  liquids.forEach((b,i)=>b.onclick=()=>selectFluid(i));
  $('reset').onclick=()=>selectFluid(state.fluid);
  $('prism').onclick=()=>{state.prism=!state.prism;updateGlass();};
  function controls(open) {
    $('sliders').hidden=!open;
    $('adjust').setAttribute('aria-expanded',String(open));
    if(open)$('ranges').querySelector('input').focus({preventScroll:true});
    else $('adjust').focus({preventScroll:true});
  }
  $('adjust').onclick=()=>controls(true);
  $('sliders').addEventListener('focusout',e=>{
    if(e.relatedTarget && !$('sliders').contains(e.relatedTarget)){
      $('sliders').hidden=true;$('adjust').setAttribute('aria-expanded','false');
    }
  });
  $('closeControls').onclick=()=>controls(false);
  document.addEventListener('pointerdown',e=>{
    if(!$('sliders').hidden && !$('sliders').contains(e.target) && !$('adjust').contains(e.target)) controls(false);
  });
  selectFluid(0);

  // Tap the output once. Neither analysis branch is routed back to the speakers.
  let context=null, banks=[], lastBass=0, kick=0;
  function connect() {
    if(!context) {
      context=new (window.AudioContext||window.webkitAudioContext)();
      const source=context.createMediaElementSource(audio);
      const output=context.createGain();
      output.connect(context.destination);
      tape=window.createWet(context,source,output);
      tape.update(state);
      const split=context.createChannelSplitter(2);
      output.connect(split);
      for(let c=0;c<2;++c) {
        const node=context.createAnalyser();
        node.fftSize=2048;node.smoothingTimeConstant=.24;
        split.connect(node,c);
        banks.push({node, freq:new Float32Array(1024), samples:new Float32Array(2048), peak:0});
      }
    }
    if(context.state!=='running')context.resume().catch(()=>status('Press play again to enable sound.'));
  }
  function animate(now) {
    if(audio.paused || audio.ended) {anim=0;return;}
    anim=requestAnimationFrame(animate);
    if(now-lastFrame<30) return;
    const dt=lastFrame?Math.min((now-lastFrame)/1000,.1):1/30;
    lastFrame=now;
    const f=context.sampleRate/2048, levels=[0,0,0];
    for(const ch of banks) {
      ch.node.getFloatFrequencyData(ch.freq);
      ch.node.getFloatTimeDomainData(ch.samples);
      let energy=[0,0,0], peak=0;
      for(let i=1;i<ch.freq.length;i++) {
        const hz=i*f;
        energy[hz<165?0:hz<2800?1:2]+=Math.pow(10,ch.freq[i]/10);
      }
      for(let i=0;i<3;i++) levels[i]=Math.max(energy[i],levels[i]);
      for(let i=ch.samples.length-900;i<ch.samples.length;i++)peak=Math.max(peak,Math.abs(ch.samples[i]));
      ch.peak=peak;
    }
    const intensity=(n,ref)=>clamp((10*Math.log10(n+1e-10)+ref)/42);
    state.left=clamp(banks[0].peak*2);state.right=clamp(banks[1].peak*2);
    state.bass=intensity(levels[0],54);state.mid=intensity(levels[1],57);state.high=intensity(levels[2],64);
    kick=Math.max(kick*Math.exp(-dt*12),clamp((state.bass-lastBass)*3.3));
    lastBass=state.bass;
    state.hit=kick;
    const samples=banks[state.left>=state.right?0:1].samples;
    for(let i=0;i<128;i++) {
      const at=samples.length-512+i*4;
      state.wave[i]=Math.tanh(.51*(samples[at]+samples[at+1]+samples[at+2]+samples[at+3]));
    }
    const bars=[state.high,state.mid,state.bass,state.mid,state.high];
    el('.signal i').forEach((b,i)=>b.style.transform='scaleY('+(.3+1.3*bars[i])+')');
    paint(state,dt);
    timeline();
  }
  function startAnimation() {
    if(!anim) {lastFrame=0; anim=requestAnimationFrame(animate);}
  }
  function playState() {
    symbol(play,audio.paused?'play':'pause');
    label(play,(audio.paused?'Play ':'Pause ')+track().name);
    if(audio.paused) {
      cancelAnimationFrame(anim);anim=0;
      el('.signal i').forEach(b=>b.style.transform='');
    }
    timeline();
  }
  function start() {
    video.pause();
    status(index<0?'Playing from your device. Your file stays in this browser.':'');
    try{connect();}catch {status('This browser cannot run the visualizer. Try the plug-in videos below.');return;}
    if(audio.ended)audio.currentTime=0;
    audio.play().catch(e=>{if(e.name!=='AbortError')status('Could not play this audio. Try an MP3, WAV or another demo.');playState();});
  }
  audio.onplay=playState;
  audio.onplaying=startAnimation;
  audio.onpause=playState;
  audio.onended=()=>{
    lastBass=kick=0;
    Object.assign(state,{left:0,right:0,bass:0,mid:0,high:0,hit:0});
    state.wave.fill(0);paint(state,0);playState();
  };
  audio.onloadedmetadata=audio.ondurationchange=audio.ontimeupdate=()=>timeline();
  audio.onerror=()=>status('Audio unavailable. Choose a different track or a local MP3 or WAV.');
  play.onclick=()=>audio.paused?start():audio.pause();
  function setTrack(i,go) {
    audio.pause();index=i;
    const item=track();
    $('trackIndex').textContent=i<0?'Local audio':'Demo 0'+(i+1)+' / 03';
    $('trackName').textContent=$('trackName').title=item.name;
    peaks=i<0?null:window.SAUCE_WAVES[item.id];
    audio.src=i<0?item.url:'media/'+item.id+'.mp3';
    audio.preload='metadata';audio.load();
    status();lastBass=kick=0;
    playState();if(go) start();
  }
  $('prev').onclick=()=>setTrack(index<0?2:(index+2)%3,!audio.paused);
  $('next').onclick=()=>setTrack((index+1)%3,!audio.paused);
  seek.oninput=()=>{
    if(!Number.isFinite(audio.duration))audio.preload='metadata';
    scrubbing=true;audio.currentTime=Number(seek.value);timeline();
  };
  seek.onchange=seek.onpointercancel=()=>{scrubbing=false;timeline();};
  seek.onkeydown=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();audio.currentTime=Math.max(0,Math.min(duration(),audio.currentTime+(e.key==='ArrowRight'?1:-1)));timeline();
    }
  };

  async function loadLocal(file) {
    if(!file)return;
    if(!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|aiff?|flac|ogg|aac)$/i.test(file.name)) {
      status('Please choose an audio file.');return;
    }
    if(local)URL.revokeObjectURL(local.url);
    const item=local={name:file.name.replace(/\.[^.]*$/,''),url:URL.createObjectURL(file),duration:0};
    setTrack(-1,true);
    // Browser decoding can allocate many times the encoded file size.
    // Large user files play by streaming with a plain scrub bar instead.
    if(file.size>24*1024*1024 || !context)return;
    try {
      if(audio.readyState<1)await new Promise(r=>audio.addEventListener('loadedmetadata',r,{once:true}));
      if(local!==item || index!==-1 || audio.duration>300)return;
      const recording=await context.decodeAudioData(await file.arrayBuffer());
      if(local!==item || index!==-1)return;
      const buf=recording.getChannelData(0), bins=[];
      for(let n=0;n<240;n++) {
        const end=Math.floor(buf.length*(n+1)/240);
        let sum=0,count=0;
        for(let i=Math.floor(buf.length*n/240);i<end;i+=7) {sum+=buf[i]**2;++count;}
        bins.push(Math.pow(sum/Math.max(1,count),.35));
      }
      const top=Math.max(.00001,...bins);
      peaks=bins.map(x=>x/top);timeline();
    }catch {} // Streaming playback can still work with unsupported waveform formats.
  }
  $('upload').onclick=()=>$('pick').click();
  $('pick').onchange=e=>{loadLocal(e.target.files[0]);e.target.value='';};
  document.addEventListener('dragover',e=>{
    if(e.dataTransfer.types.includes('Files')) {e.preventDefault();el('.drop')[0].hidden=false;}
  });
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)el('.drop')[0].hidden=true;});
  document.addEventListener('drop',e=>{
    e.preventDefault();el('.drop')[0].hidden=true;
    if(!document.body.classList.contains('big')) $('playground').scrollIntoView();
    loadLocal(e.dataTransfer.files[0]);
  });
  window.addEventListener('resize',timeline);
  new ResizeObserver(timeline).observe(waveform);
  const enlarge=$('expandView');
  function view(big) {
    document.body.classList.toggle('big',big);
    el('header,footer,.block').forEach(x=>x.inert=big);
    enlarge.setAttribute('aria-pressed',String(big));
    label(enlarge,big?'Return to playground':'Enlarge machine');
    symbol(enlarge,big?'reduce':'expand');
    if(!big)$('playground').scrollIntoView({block:'nearest',behavior:'instant'});
    timeline();
  }
  enlarge.onclick=()=>view(!document.body.classList.contains('big'));
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      if(!$('sliders').hidden)controls(false);
      if(document.body.classList.contains('big'))view(false);
    }
  });
  function filmState() {
    clips.forEach((b,i)=>{
      const selected=i===filmIndex,playing=selected&&!video.paused;
      b.setAttribute('aria-pressed',String(selected));
      symbol(b,playing?'pause':'play');
      b.setAttribute('aria-label',(playing?'Pause ':'Play ')+films[i].name+' video');
    });
  }
  video.onplay=()=>{if(!video.paused)audio.pause();filmState();};
  video.onpause=filmState;
  video.onerror=()=>{$('videoError').hidden=false;$('videoError').textContent='Video unavailable. Try another demo.';};
  clips.forEach((b,i)=>b.onclick=()=>{
    if(filmIndex===i && !video.paused) {video.pause();return;}
    if(filmIndex!==i) {
      filmIndex=i;
      const film=films[i], comparison=film.id==='dry-vs-wet';
      video.height=comparison?1440:1086;
      if(comparison) {
        video.poster='media/dry-vs-wet.jpg';
        video.append(comparisonCaptions);
      } else {
        comparisonCaptions.remove();
        if(film.id==='capillary-i')video.poster='media/film.jpg';
        else video.removeAttribute('poster');
      }
      video.src='media/'+film.id+'.mp4';
      video.setAttribute('aria-label','Secret Sauce playing '+film.name);
    }
    $('videoError').hidden=true;
    audio.pause();
    video.play().catch(e=>{if(e.name!=='AbortError')video.onerror();});
    if(video.getBoundingClientRect().bottom>innerHeight)video.scrollIntoView({block:'nearest'});
    filmState();
  });
  filmState();
  document.fonts.ready.then(timeline);
})();
