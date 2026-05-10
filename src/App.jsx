import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Play, Square, Crown, Zap, Disc, Plus, Copy, Sliders, 
  MousePointer2, Pencil, Scissors, Magnet, Clock, 
  Settings, FolderOpen, Save, Download, Music, Mic, Radio, Speaker, Drum,
  ChevronDown, Check, X, Piano, FileAudio, UploadCloud, Activity, Palette, Trash2, CopyPlus,
  Sun, Moon, Circle, Power, FilePlus, Loader2
} from 'lucide-react';

// --- НАСТРОЙКИ И КОНСТАНТЫ ---
const TOTAL_SECONDS = 120;
const GRID_SIZE = 0.25;
const PR_ZOOM_X = 150; 

const ICONS_MAP = { Crown, Zap, Disc, Music, Mic, Radio, Speaker, Drum, Piano };
const TRACK_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#ec4899'];

const INSTRUMENTS = {
  syntheluper: { name: 'Синтелупер', type: 'analog', osc1: 'sawtooth', osc2: 'square', cutoff: 1500, attack: 0.05, decay: 0.1, sustain: 0.4, release: 0.2 },
  gitarochka: { name: 'Гитарочка', type: 'pluck', damping: 2000, feedback: 0.96, sharpness: 0.05 }
};

const FX_TYPES = {
  EQ: { name: 'Эквалайзер', params: { low: 0, mid: 0, high: 0 } },
  Compressor: { name: 'Компрессор', params: { threshold: -24, ratio: 4, attack: 0.003, release: 0.25 } },
  Delay: { name: 'Дилей', params: { time: 0.3, feedback: 0.4, mix: 0.5 } },
  Reverb: { name: 'Реверб.', params: { mix: 0.5, time: 2.0 } },
  Distortion: { name: 'Дисторшн', params: { amount: 50, mix: 1.0 } },
  Flanger: { name: 'Фленджер', params: { speed: 0.5, depth: 0.005, mix: 0.5 } },
  DeEsser: { name: 'Диэссер', params: { threshold: -20 }, isMock: true },
  Pitcher: { name: 'Питчер', params: { shift: 0 }, isMock: true },
  Octaver: { name: 'Октавер', params: { mix: 0.5 }, isMock: true }
};

// --- ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ---
const createNoiseBuffer = (audioCtx) => {
  const bufferSize = audioCtx.sampleRate * 2;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const output = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;
  return buffer;
};

const createReverbIR = (audioCtx, duration = 2) => {
  const sampleRate = audioCtx.sampleRate;
  const length = sampleRate * duration;
  const impulse = audioCtx.createBuffer(2, length, sampleRate);
  for (let i = 0; i < 2; i++) {
    const channel = impulse.getChannelData(i);
    for (let j = 0; j < length; j++) channel[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / length, 2);
  }
  return impulse;
};

const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const PITCH_MAP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const getNoteName = (midi) => `${PITCH_MAP[midi % 12]}${Math.floor(midi / 12) - 1}`;

// --- WAV EXPORTER ---
const audioBufferToWav = (buffer) => {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const result = numChannels === 2 ? new Float32Array(buffer.length * 2) : buffer.getChannelData(0);
  if (numChannels === 2) {
    const l = buffer.getChannelData(0); const r = buffer.getChannelData(1);
    for (let i = 0; i < buffer.length; i++) { result[i*2] = l[i]; result[i*2+1] = r[i]; }
  }
  const bufferLength = 44 + result.length * 2;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);
  const writeString = (v, offset, str) => { for (let i = 0; i < str.length; i++) v.setUint8(offset + i, str.charCodeAt(i)); };
  writeString(view, 0, 'RIFF'); view.setUint32(4, 36 + result.length * 2, true); writeString(view, 8, 'WAVE'); writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, numChannels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true); view.setUint16(32, numChannels * 2, true); view.setUint16(34, 16, true);
  writeString(view, 36, 'data'); view.setUint32(40, result.length * 2, true);
  let offset = 44;
  for (let i = 0; i < result.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, result[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }
  return new Blob([view], { type: 'audio/wav' });
};

const blobToBase64 = (blob) => new Promise(res => { const r = new FileReader(); r.onloadend = () => res(r.result); r.readAsDataURL(blob); });

// --- КОМПОНЕНТ WAVEFORM (OPTIMIZED WITH CANVAS) ---
const ClipWaveform = React.memo(({ clip, width, height }) => {
  const canvasRef = useRef(null);
  
  useEffect(() => {
    if (!canvasRef.current || clip.type === 'midi') return;
    const ctx = canvasRef.current.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    
    const mid = height / 2;
    const vol = clip.normalized ? 1.5 : 1.0;
    const drawMax = height / 2.2;

    ctx.beginPath();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = clip.isRecording ? '#ef4444' : 'rgba(255,255,255,0.9)';

    if (clip.isRecording && clip.waveformPoints) {
      if (clip.waveformPoints.length === 0) return;
      clip.waveformPoints.forEach((amp, i) => {
        const x = (i / clip.waveformPoints.length) * width;
        const h = Math.min(1.0, amp * vol) * drawMax;
        ctx.moveTo(x, mid - h); ctx.lineTo(x, mid + h);
      });
    } else if (clip.buffer) {
      const data = clip.buffer.getChannelData(0);
      const startSample = Math.floor((clip.offset || 0) * clip.buffer.sampleRate);
      const endSample = Math.min(data.length, Math.floor(((clip.offset || 0) + clip.duration) * clip.buffer.sampleRate));
      const step = Math.max(1, Math.ceil((endSample - startSample) / width));
      
      for (let i = 0; i < width; i++) {
        let min = 1.0, max = -1.0;
        for (let j = 0; j < step; j++) {
          const idx = startSample + (i * step) + j;
          if (idx < data.length) {
             const dat = data[idx];
             if (dat < min) min = dat;
             if (dat > max) max = dat;
          }
        }
        const hMax = Math.min(1.0, Math.abs(max) * vol) * drawMax;
        const hMin = Math.min(1.0, Math.abs(min) * vol) * drawMax;
        ctx.moveTo(i, mid - hMax); ctx.lineTo(i, mid + hMin);
      }
    } else {
      for(let i=0; i<width; i++) {
        const t = (clip.offset || 0) + (i / width) * clip.duration;
        let env = clip.type === 'kick' ? Math.exp(-t * 12) : (clip.type === 'snare' ? Math.exp(-t * 6) : (clip.type === 'hihat' ? Math.exp(-t * 25) : 1));
        const h = Math.min(1.0, Math.max(0, Math.sin(t * 50) * env) * vol) * drawMax;
        ctx.moveTo(i, mid - h); ctx.lineTo(i, mid + h);
      }
    }
    ctx.stroke();
  }, [clip, width, height, clip.waveformPoints]);

  if (clip.type === 'midi') {
    const offset = clip.offset || 0;
    return (
      <div className="absolute top-0 left-0 w-full h-full opacity-80 pointer-events-none">
        {clip.notes?.map(note => {
          const absStart = note.start - offset;
          const absEnd = absStart + note.duration;
          if (absEnd < 0 || absStart > clip.duration) return null; 
          const drawStart = Math.max(0, absStart);
          const drawEnd = Math.min(clip.duration, absEnd);
          return (
            <div key={note.id} className="absolute bg-white/90 rounded-sm shadow-sm"
                 style={{ left: `${(drawStart / clip.duration) * 100}%`, width: `${((drawEnd - drawStart) / clip.duration) * 100}%`, top: `${100 - ((note.note - 48) / 24) * 100}%`, height: '15%' }} />
          )
        })}
      </div>
    );
  }

  return <canvas ref={canvasRef} width={width} height={height} className="w-full h-full pointer-events-none" />;
});

// --- ГЛАВНЫЙ КОМПОНЕНТ ---
export default function App() {
  const [theme, setTheme] = useState('dark');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [zoomX, setZoomX] = useState(100);
  const [zoomY, setZoomY] = useState(80);
  const [bottomView, setBottomView] = useState('mixer'); 
  const [activeTool, setActiveTool] = useState('pointer'); 
  const [snapToGrid, setSnapToGrid] = useState(true);
  
  const [activeWindowFocus, setActiveWindowFocus] = useState(null); // 'synth' or 'fx'

  const [activeMenu, setActiveMenu] = useState(null); 
  const [showAddTrackMenu, setShowAddTrackMenu] = useState(false);
  const [armedTrackId, setArmedTrackId] = useState(null);
  const [selectedInputId, setSelectedInputId] = useState(null);
  const [showInputMenu, setShowInputMenu] = useState(null);

  const [selectedClipId, setSelectedClipId] = useState(null);
  const [clipboard, setClipboard] = useState(null);
  const [contextMenu, setContextMenu] = useState(null); 
  const [trackContextMenu, setTrackContextMenu] = useState(null);
  const [editingTrackId, setEditingTrackId] = useState(null);
  const [iconPickerTrackId, setIconPickerTrackId] = useState(null);
  
  const [synthEditorTrackId, setSynthEditorTrackId] = useState(null); 
  const [synthPos, setSynthPos] = useState({ x: 300, y: 150 });
  const [fxEditor, setFxEditor] = useState(null); 

  const [dragState, setDragState] = useState(null); 
  const [toastMessage, setToastMessage] = useState(null);
  const [audioDevices, setAudioDevices] = useState({ inputs: [], outputs: [] });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  
  const [isExporting, setIsExporting] = useState(false);
  const [isProcessingProject, setIsProcessingProject] = useState(false);
  const [customDialog, setCustomDialog] = useState(null);

  const timelineRef = useRef(null);
  const prTimelineRef = useRef(null);
  const tracksContainerRef = useRef(null);
  const fileInputRef = useRef(null);
  
  const [master, setMaster] = useState({ volume: 0.8, pan: 0 });

  const DEFAULT_TRACKS = [
    { id: 't1', name: 'СИНТЕЛУПЕР', iconName: 'Piano', type: 'instrument', instrument: 'syntheluper', params: {...INSTRUMENTS.syntheluper}, color: '#8b5cf6', volume: 0.8, pan: 0, muted: false, solo: false, mono: false, fx: [] },
    { id: 't2', name: 'БИТ', iconName: 'Drum', type: 'audio', color: '#3b82f6', volume: 0.9, pan: 0, muted: false, solo: false, mono: true, fx: [] },
  ];
  const DEFAULT_CLIPS = [
    { id: 'c1', trackId: 't1', name: 'Аккорды', startTime: 0, duration: 4, offset: 0, type: 'midi', notes: [
      { id: 'n1', note: 60, start: 0, duration: 1 }, { id: 'n2', note: 64, start: 0, duration: 1 }, { id: 'n3', note: 67, start: 0, duration: 1 },
      { id: 'n4', note: 62, start: 1, duration: 1 }, { id: 'n5', note: 65, start: 1, duration: 1 }, { id: 'n6', note: 69, start: 1, duration: 1 }
    ]},
    { id: 'c2', trackId: 't3', name: 'Kick', startTime: 0, duration: 0.5, offset: 0, type: 'kick', normalized: false },
    { id: 'c3', trackId: 't3', name: 'Kick', startTime: 1, duration: 0.5, offset: 0, type: 'kick', normalized: false },
  ];

  const [tracks, setTracks] = useState(DEFAULT_TRACKS);
  const [clips, setClips] = useState(DEFAULT_CLIPS);
  
  const tracksRef = useRef(tracks);
  const clipsRef = useRef(clips);
  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  useEffect(() => { clipsRef.current = clips; }, [clips]);

  const getColors = () => ({
    bgMain: theme === 'dark' ? 'bg-[#09090b]' : 'bg-[#fdfbf7]', 
    bgPanel: theme === 'dark' ? 'bg-[#111113]' : 'bg-[#f2efe9]',
    bgElement: theme === 'dark' ? 'bg-[#18181b]' : 'bg-[#ffffff]',
    bgHover: theme === 'dark' ? 'hover:bg-[#27272a]' : 'hover:bg-[#e6e2d8]',
    border: theme === 'dark' ? 'border-[#27272a]' : 'border-[#dcd8ce]',
    textMain: theme === 'dark' ? 'text-zinc-100' : 'text-slate-800',
    textSecondary: theme === 'dark' ? 'text-zinc-300' : 'text-slate-700',
    textMuted: theme === 'dark' ? 'text-zinc-400' : 'text-slate-500',
    textFaint: theme === 'dark' ? 'text-zinc-500' : 'text-slate-400',
    inputBg: theme === 'dark' ? 'bg-zinc-800' : 'bg-slate-200',
  });
  const c = getColors();

  // --- Web Audio Refs ---
  const audioCtxRef = useRef(null);
  const masterGainRef = useRef(null);
  const masterPannerRef = useRef(null);
  const masterAnalyserRef = useRef(null); // MASTER VU METER
  
  const trackInputGainsRef = useRef({});
  const trackAnalysersRef = useRef({});
  const trackFaderGainsRef = useRef({});
  const trackPannersRef = useRef({});
  
  // Реестр аудио-параметров эффектов для мгновенного обновления без щелчков
  const trackFXParamsRef = useRef({}); 
  const trackFXNodesRef = useRef({}); // Хранит физические ноды для дисконнекта
  
  const noiseBufferRef = useRef(null);
  const playbackStartTimeRef = useRef(0);
  const scheduledNodesRef = useRef([]);
  const animationFrameRef = useRef(null);
  const meterAnimationFrameRef = useRef(null);
  
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordingClipIdRef = useRef(null);
  const recordingStreamRef = useRef(null);

  const showToast = (msg) => { setToastMessage(msg); setTimeout(() => setToastMessage(null), 3000); };

  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then(devices => {
      setAudioDevices({ inputs: devices.filter(d => d.kind === 'audioinput'), outputs: devices.filter(d => d.kind === 'audiooutput') });
    }).catch(()=>{});
  }, []);

  const getAudioCtx = () => {
    if (!audioCtxRef.current) audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtxRef.current;
  };

  // Построение графа эффектов (Один раз при изменении количества эффектов)
  const buildFXChain = useCallback((ctx, inputNode, trackId, track) => {
    let currentNode = inputNode;
    trackFXParamsRef.current[trackId] = {}; 
    trackFXNodesRef.current[trackId] = [];

    if (!track.fx || track.fx.length === 0) return currentNode;

    track.fx.forEach(fxConfig => {
      if (!fxConfig.enabled || FX_TYPES[fxConfig.type]?.isMock) return;
      const p = fxConfig.params;
      let fxNodeOut = null, fxNodeIn = null;

      if (fxConfig.type === 'EQ') {
        const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 250; low.gain.value = p.low;
        const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.gain.value = p.mid;
        const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 4000; high.gain.value = p.high;
        low.connect(mid); mid.connect(high); fxNodeIn = low; fxNodeOut = high;
        trackFXParamsRef.current[trackId][fxConfig.id] = { low: low.gain, mid: mid.gain, high: high.gain };
        trackFXNodesRef.current[trackId].push(low, mid, high);
      } 
      else if (fxConfig.type === 'Compressor') {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = p.threshold; comp.ratio.value = p.ratio; comp.attack.value = p.attack; comp.release.value = p.release;
        fxNodeIn = comp; fxNodeOut = comp;
        trackFXParamsRef.current[trackId][fxConfig.id] = { threshold: comp.threshold, ratio: comp.ratio, attack: comp.attack, release: comp.release };
        trackFXNodesRef.current[trackId].push(comp);
      }
      else if (fxConfig.type === 'Delay') {
        const delay = ctx.createDelay(2.0); delay.delayTime.value = p.time;
        const feedback = ctx.createGain(); feedback.gain.value = p.feedback;
        const mix = ctx.createGain(); mix.gain.value = p.mix;
        const dry = ctx.createGain(); dry.gain.value = 1 - p.mix;
        const out = ctx.createGain();
        delay.connect(feedback); feedback.connect(delay); delay.connect(mix); mix.connect(out);
        fxNodeIn = ctx.createGain(); fxNodeIn.connect(delay); fxNodeIn.connect(dry); dry.connect(out);
        fxNodeOut = out;
        trackFXParamsRef.current[trackId][fxConfig.id] = { time: delay.delayTime, feedback: feedback.gain, mix: mix.gain, dry: dry.gain };
        trackFXNodesRef.current[trackId].push(delay, feedback, mix, dry, out, fxNodeIn);
      }
      else if (fxConfig.type === 'Reverb') {
        const conv = ctx.createConvolver(); conv.buffer = createReverbIR(ctx, p.time);
        const mix = ctx.createGain(); mix.gain.value = p.mix;
        const dry = ctx.createGain(); dry.gain.value = 1 - p.mix;
        const out = ctx.createGain();
        conv.connect(mix); mix.connect(out);
        fxNodeIn = ctx.createGain(); fxNodeIn.connect(conv); fxNodeIn.connect(dry); dry.connect(out);
        fxNodeOut = out;
        trackFXParamsRef.current[trackId][fxConfig.id] = { mix: mix.gain, dry: dry.gain };
        trackFXNodesRef.current[trackId].push(conv, mix, dry, out, fxNodeIn);
      }
      else if (fxConfig.type === 'Distortion') {
        const ws = ctx.createWaveShaper(); const curve = new Float32Array(400); const k = typeof p.amount === 'number' ? p.amount : 50;
        for(let i=0; i<400; i++) { const x = i * 2 / 400 - 1; curve[i] = (3 + k) * x * 20 * (Math.PI / 180) / (Math.PI + k * Math.abs(x)); }
        ws.curve = curve;
        const mix = ctx.createGain(); mix.gain.value = p.mix; const dry = ctx.createGain(); dry.gain.value = 1 - p.mix; const out = ctx.createGain();
        ws.connect(mix); mix.connect(out);
        fxNodeIn = ctx.createGain(); fxNodeIn.connect(ws); fxNodeIn.connect(dry); dry.connect(out);
        fxNodeOut = out;
        trackFXParamsRef.current[trackId][fxConfig.id] = { mix: mix.gain, dry: dry.gain };
        trackFXNodesRef.current[trackId].push(ws, mix, dry, out, fxNodeIn);
      }
      else if (fxConfig.type === 'Flanger') {
        const delay = ctx.createDelay(1.0); delay.delayTime.value = 0.005;
        const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = p.speed;
        const oscGain = ctx.createGain(); oscGain.gain.value = p.depth;
        osc.connect(oscGain); oscGain.connect(delay.delayTime); osc.start();
        const mix = ctx.createGain(); mix.gain.value = p.mix; const dry = ctx.createGain(); dry.gain.value = 1 - p.mix; const out = ctx.createGain();
        delay.connect(mix); mix.connect(out);
        fxNodeIn = ctx.createGain(); fxNodeIn.connect(delay); fxNodeIn.connect(dry); dry.connect(out);
        fxNodeOut = out;
        trackFXParamsRef.current[trackId][fxConfig.id] = { speed: osc.frequency, depth: oscGain.gain, mix: mix.gain, dry: dry.gain };
        trackFXNodesRef.current[trackId].push(delay, osc, oscGain, mix, dry, out, fxNodeIn);
      }
      
      if (fxNodeIn && fxNodeOut) { currentNode.connect(fxNodeIn); currentNode = fxNodeOut; }
    });
    return currentNode;
  }, []);

  const fullTrackRebuild = useCallback((trackId, track) => {
    const ctx = getAudioCtx();
    const input = trackInputGainsRef.current[trackId];
    const analyser = trackAnalysersRef.current[trackId];
    const fader = trackFaderGainsRef.current[trackId];
    if (!input || !analyser || !fader) return;

    input.disconnect();
    if (trackFXNodesRef.current[trackId]) { trackFXNodesRef.current[trackId].forEach(n => {try{n.disconnect()}catch(e){}}); }
    
    const finalNode = buildFXChain(ctx, input, trackId, track);
    finalNode.connect(analyser);
  }, [buildFXChain]);

  // ОБНОВЛЕНИЕ ПАРАМЕТРОВ В РЕАЛЬНОМ ВРЕМЕНИ
  useEffect(() => {
    if (!audioCtxRef.current) return;
    const ctx = audioCtxRef.current;
    
    // Master
    if (masterGainRef.current) {
        masterGainRef.current.gain.setTargetAtTime(master.volume, ctx.currentTime, 0.01);
        masterPannerRef.current.pan.setTargetAtTime(master.pan, ctx.currentTime, 0.01);
    }

    // Tracks (Volume, Pan, FX Params)
    const isAnySolo = tracks.some(t => t.solo);
    tracks.forEach(track => {
      const fader = trackFaderGainsRef.current[track.id];
      const panner = trackPannersRef.current[track.id];
      if (fader && panner) {
        let targetVol = track.muted ? 0 : (isAnySolo && !track.solo ? 0 : track.volume);
        fader.gain.setTargetAtTime(targetVol, ctx.currentTime, 0.01);
        panner.pan.setTargetAtTime(track.pan, ctx.currentTime, 0.01);
        fader.channelCount = track.mono ? 1 : 2;
        fader.channelCountMode = track.mono ? 'explicit' : 'max';
      }

      // Обновляем параметры FX плавно, если они уже существуют (без ребилда)
      if (track.fx && trackFXParamsRef.current[track.id]) {
        let needsRebuild = false;
        track.fx.forEach(fx => {
          const storedParams = trackFXParamsRef.current[track.id][fx.id];
          if (!storedParams) { needsRebuild = true; return; } // Добавлен новый эффект
          
          Object.keys(fx.params).forEach(key => {
            if (storedParams[key] && storedParams[key].setValueAtTime) {
               storedParams[key].setTargetAtTime(fx.params[key], ctx.currentTime, 0.05);
            }
            if (key === 'mix' && storedParams['dry']) { // Инверсия для dry/wet
               storedParams['dry'].setTargetAtTime(1 - fx.params.mix, ctx.currentTime, 0.05);
            }
          });
        });
        
        // Если изменился состав эффектов или их порядок — полный ребилд трека
        if (needsRebuild || track.fx.length !== Object.keys(trackFXParamsRef.current[track.id]).length) {
           fullTrackRebuild(track.id, track);
        }
      }
    });
  }, [tracks, master, fullTrackRebuild]);

  const initAudio = useCallback(() => {
    const ctx = getAudioCtx();
    if (!masterGainRef.current) {
      masterPannerRef.current = ctx.createStereoPanner();
      masterGainRef.current = ctx.createGain();
      masterAnalyserRef.current = ctx.createAnalyser(); // АНАЛИЗАТОР МАСТЕРА
      
      masterPannerRef.current.connect(masterGainRef.current);
      masterGainRef.current.connect(masterAnalyserRef.current);
      masterAnalyserRef.current.connect(ctx.destination);
      noiseBufferRef.current = createNoiseBuffer(ctx);
    }
    if (ctx.state === 'suspended') ctx.resume();
    
    tracks.forEach(track => {
      if (!trackInputGainsRef.current[track.id]) {
        trackInputGainsRef.current[track.id] = ctx.createGain();
        trackAnalysersRef.current[track.id] = ctx.createAnalyser();
        trackFaderGainsRef.current[track.id] = ctx.createGain();
        trackPannersRef.current[track.id] = ctx.createStereoPanner();
        
        trackAnalysersRef.current[track.id].connect(trackFaderGainsRef.current[track.id]);
        trackFaderGainsRef.current[track.id].connect(trackPannersRef.current[track.id]);
        trackPannersRef.current[track.id].connect(masterPannerRef.current);
        
        fullTrackRebuild(track.id, track);
      }
    });

    if (!meterAnimationFrameRef.current) {
      const drawMeters = () => {
        // Треки
        tracksRef.current.forEach(t => {
          const analyser = trackAnalysersRef.current[t.id];
          if (analyser) {
            const dataArray = new Float32Array(analyser.frequencyBinCount);
            analyser.getFloatTimeDomainData(dataArray);
            let peak = 0; for(let i=0; i<dataArray.length; i++) peak = Math.max(peak, Math.abs(dataArray[i]));
            const peakDB = 20 * Math.log10(Math.max(peak, 0.0001));
            const level = Math.max(0, Math.min(100, ((peakDB + 60) / 60) * 100)); 
            const meterEl = document.getElementById(`meter-${t.id}`);
            if (meterEl) {
              meterEl.style.height = `${level}%`;
              meterEl.style.backgroundColor = level > 90 ? '#ef4444' : (level > 75 ? '#f59e0b' : '#10b981');
            }
          }
        });
        
        // Мастер канал
        if (masterAnalyserRef.current) {
            const mData = new Float32Array(masterAnalyserRef.current.frequencyBinCount);
            masterAnalyserRef.current.getFloatTimeDomainData(mData);
            let mPeak = 0; for(let i=0; i<mData.length; i++) mPeak = Math.max(mPeak, Math.abs(mData[i]));
            const mPeakDB = 20 * Math.log10(Math.max(mPeak, 0.0001));
            const mLevel = Math.max(0, Math.min(100, ((mPeakDB + 60) / 60) * 100)); 
            const mEl = document.getElementById('meter-master');
            if (mEl) {
               mEl.style.height = `${mLevel}%`;
               mEl.style.backgroundColor = mLevel > 90 ? '#ef4444' : (mLevel > 75 ? '#f59e0b' : '#10b981');
            }
        }
        
        meterAnimationFrameRef.current = requestAnimationFrame(drawMeters);
      };
      drawMeters();
    }
  }, [tracks, fullTrackRebuild]);

  const playInstrument = (note, time, duration, track, ctx, destNode) => {
    const params = track.params || INSTRUMENTS.syntheluper;
    if (params.type === 'pluck') {
      const freq = midiToFreq(note.note);
      const bufferSize = ctx.sampleRate * (params.sharpness || 0.05); 
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      
      const noise = ctx.createBufferSource(); noise.buffer = buffer;
      const delay = ctx.createDelay(1); delay.delayTime.value = 1 / freq;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = params.damping || 2000;
      const feedback = ctx.createGain(); feedback.gain.value = params.feedback || 0.95;
      const outputGain = ctx.createGain();
      outputGain.gain.setValueAtTime(1, time); outputGain.gain.linearRampToValueAtTime(0.001, time + duration); 
      
      noise.connect(delay); delay.connect(filter); filter.connect(feedback); feedback.connect(delay);
      delay.connect(outputGain); outputGain.connect(destNode);
      noise.start(time);
      return [noise, outputGain, delay, filter, feedback]; 
    } else {
      const osc1 = ctx.createOscillator(); const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter(); const gain = ctx.createGain();
      
      osc1.type = params.osc1; osc2.type = params.osc2;
      const freq = midiToFreq(note.note);
      osc1.frequency.setValueAtTime(freq, time); osc2.frequency.setValueAtTime(freq * 1.005, time);
      
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(params.cutoff, time); filter.frequency.exponentialRampToValueAtTime(params.cutoff * 0.5, time + duration);
      osc1.connect(filter); osc2.connect(filter); filter.connect(gain); gain.connect(destNode);
      
      gain.gain.setValueAtTime(0, time); gain.gain.linearRampToValueAtTime(1.0, time + params.attack);
      gain.gain.linearRampToValueAtTime(params.sustain, time + params.attack + params.decay);
      gain.gain.setValueAtTime(params.sustain, time + duration - params.release); gain.gain.linearRampToValueAtTime(0.001, time + duration);
      
      osc1.start(time); osc1.stop(time + duration); osc2.start(time); osc2.stop(time + duration);
      return [osc1, osc2, gain];
    }
  };

  const playAudioBuffer = (buffer, time, offset, duration, ctx, destNode, normalized) => {
    const source = ctx.createBufferSource(); const gain = ctx.createGain();
    source.buffer = buffer; source.connect(gain); gain.connect(destNode);
    gain.gain.value = normalized ? 1.5 : 1.0;
    source.start(time, offset, duration);
    return [source, gain];
  };

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    scheduledNodesRef.current.forEach(node => { 
      try { 
        if (node.stop) node.stop(); 
        if (node.gain) { node.gain.cancelScheduledValues(audioCtxRef.current.currentTime); node.gain.setValueAtTime(0, audioCtxRef.current.currentTime); }
        node.disconnect(); 
      } catch (e) {} 
    });
    scheduledNodesRef.current = [];
  }, []);

  const startPlayback = useCallback(async (isRecMode = false) => {
    initAudio(); 
    if (!isRecMode) stopPlayback(); 
    setIsPlaying(true);
    
    const ctx = audioCtxRef.current;
    const startTime = ctx.currentTime + 0.05;
    playbackStartTimeRef.current = startTime - playheadTime;
    
    clipsRef.current.forEach(clip => {
      if (clip.isRecording || clip.startTime + clip.duration < playheadTime) return;
      const track = tracksRef.current.find(t => t.id === clip.trackId);
      if (!track || track.muted) return;
      
      let clipPlayTime = startTime + (clip.startTime - playheadTime);
      let playbackOffset = clip.offset || 0; 
      let actualDurationToPlay = clip.duration;
      
      if (clip.startTime < playheadTime) {
        const timePassed = playheadTime - clip.startTime;
        playbackOffset += timePassed;
        clipPlayTime = startTime; 
        actualDurationToPlay -= timePassed;
      }

      const dest = trackInputGainsRef.current[track.id];

      if (clip.type === 'midi' && clip.notes) {
        clip.notes.forEach(note => {
          const noteProjectTime = clip.startTime - (clip.offset || 0) + note.start;
          if (noteProjectTime + note.duration < playheadTime || noteProjectTime < clip.startTime || noteProjectTime >= clip.startTime + clip.duration) return; 
          let notePlayTime = startTime + (noteProjectTime - playheadTime);
          if (noteProjectTime < playheadTime) notePlayTime = startTime; 
          const nodes = playInstrument(note, notePlayTime, note.duration, track, ctx, dest);
          scheduledNodesRef.current.push(...nodes);
        });
      } else if (clip.type === 'audio' && clip.buffer) {
        const nodes = playAudioBuffer(clip.buffer, clipPlayTime, playbackOffset, actualDurationToPlay, ctx, dest, clip.normalized);
        scheduledNodesRef.current.push(...nodes);
      }
    });

    let frameCount = 0;
    const updatePlayhead = () => {
      const currentVisualTime = ctx.currentTime - playbackStartTimeRef.current;
      if (currentVisualTime >= TOTAL_SECONDS) { 
        if (isRecording) stopRecording(); else stopPlayback(); return; 
      }
      setPlayheadTime(Math.max(0, currentVisualTime));
      
      if (isRecording && trackAnalysersRef.current[armedTrackId] && recordingClipIdRef.current) {
        frameCount++;
        if (frameCount % 3 === 0) { 
            const analyser = trackAnalysersRef.current[armedTrackId];
            const dataArray = new Float32Array(analyser.frequencyBinCount);
            analyser.getFloatTimeDomainData(dataArray);
            let peak = 0;
            for(let i=0; i<dataArray.length; i++) {
               const val = Math.abs(dataArray[i]);
               if (val > peak) peak = val;
            }
            const displayAmp = peak * 2.5; 
            
            setClips(prev => prev.map(c => {
               if (c.id === recordingClipIdRef.current) {
                   return { ...c, duration: Math.max(0.1, currentVisualTime - c.startTime), waveformPoints: [...(c.waveformPoints || []), displayAmp] };
               }
               return c;
            }));
        }
      }
      animationFrameRef.current = requestAnimationFrame(updatePlayhead);
    };
    animationFrameRef.current = requestAnimationFrame(updatePlayhead);
  }, [initAudio, stopPlayback, playheadTime, isRecording, armedTrackId]);

  const togglePlayback = () => { isRecording ? stopRecording() : (isPlaying ? stopPlayback() : startPlayback()); };

  const stopRecording = () => {
    setIsRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') mediaRecorderRef.current.stop();
    if (recordingStreamRef.current) recordingStreamRef.current.getTracks().forEach(t => t.stop());
    stopPlayback();
  };

  const toggleRecord = async () => {
    if (isRecording) return stopRecording();
    if (!armedTrackId) return showToast('Сначала выберите дорожку для записи (Кнопка ⏺ на дорожке)');
    
    initAudio();
    const ctx = getAudioCtx();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: selectedInputId ? { deviceId: { exact: selectedInputId } } : true });
      recordingStreamRef.current = stream;
      
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      recordedChunksRef.current = [];
      mediaRecorder.ondataavailable = e => { if (e.data.size > 0) recordedChunksRef.current.push(e.data); };
      
      mediaRecorder.onstop = async () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'audio/webm' }); 
        const arrayBuffer = await blob.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
        setClips(prev => prev.map(c => c.id === recordingClipIdRef.current ? {
            ...c, isRecording: false, buffer: audioBuffer, duration: audioBuffer.duration, waveformPoints: undefined
        } : c));
      };
      
      const source = ctx.createMediaStreamSource(stream);
      source.connect(trackInputGainsRef.current[armedTrackId]); 
      
      const recClipId = `rec_${Date.now()}`;
      recordingClipIdRef.current = recClipId;
      setClips(prev => [...prev, { id: recClipId, trackId: armedTrackId, name: 'Запись...', startTime: playheadTime, duration: 0.1, offset: 0, type: 'audio', isRecording: true, waveformPoints: [] }]);
      
      setIsRecording(true); mediaRecorder.start(); startPlayback(true); 
    } catch (err) { showToast('Ошибка доступа к микрофону.'); }
  };

  const handleExport = async () => {
    setActiveModal(null); setIsExporting(true);
    try {
      const totalTime = Math.max(...clips.map(c => c.startTime + c.duration), 5) + 2; 
      const sampleRate = 44100;
      const offCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, sampleRate * totalTime, sampleRate);
      
      const offMasterGain = offCtx.createGain(); offMasterGain.gain.value = master.volume;
      const offMasterPan = offCtx.createStereoPanner(); offMasterPan.pan.value = master.pan;
      offMasterPan.connect(offMasterGain); offMasterGain.connect(offCtx.destination);
      
      const offTrackInputs = {};
      const isAnySolo = tracks.some(t => t.solo);

      tracks.forEach(track => {
        const inputGain = offCtx.createGain();
        const faderGain = offCtx.createGain();
        const panner = offCtx.createStereoPanner();
        
        faderGain.gain.value = track.muted ? 0 : (isAnySolo && !track.solo ? 0 : track.volume);
        panner.pan.value = track.pan;
        faderGain.channelCount = track.mono ? 1 : 2;
        faderGain.channelCountMode = track.mono ? 'explicit' : 'max';

        // Имитация buildFXChain для оффлайна
        let currentNode = inputGain;
        if (track.fx) {
          track.fx.forEach(fxConfig => {
            if (!fxConfig.enabled || FX_TYPES[fxConfig.type]?.isMock) return;
            const p = fxConfig.params; let fxNodeOut = null, fxNodeIn = null;
            if (fxConfig.type === 'EQ') {
              const low = offCtx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 250; low.gain.value = p.low;
              const mid = offCtx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.gain.value = p.mid;
              const high = offCtx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 4000; high.gain.value = p.high;
              low.connect(mid); mid.connect(high); fxNodeIn = low; fxNodeOut = high;
            } else if (fxConfig.type === 'Compressor') {
              const comp = offCtx.createDynamicsCompressor(); comp.threshold.value = p.threshold; comp.ratio.value = p.ratio; comp.attack.value = p.attack; comp.release.value = p.release;
              fxNodeIn = comp; fxNodeOut = comp;
            } else if (fxConfig.type === 'Delay') {
              const delay = offCtx.createDelay(2.0); delay.delayTime.value = p.time; const feedback = offCtx.createGain(); feedback.gain.value = p.feedback;
              const mix = offCtx.createGain(); mix.gain.value = p.mix; const dry = offCtx.createGain(); dry.gain.value = 1 - p.mix; const out = offCtx.createGain();
              delay.connect(feedback); feedback.connect(delay); delay.connect(mix); mix.connect(out);
              fxNodeIn = offCtx.createGain(); fxNodeIn.connect(delay); fxNodeIn.connect(dry); dry.connect(out); fxNodeOut = out;
            } else if (fxConfig.type === 'Reverb') {
              const conv = offCtx.createConvolver(); conv.buffer = createReverbIR(offCtx, p.time);
              const mix = offCtx.createGain(); mix.gain.value = p.mix; const dry = offCtx.createGain(); dry.gain.value = 1 - p.mix; const out = offCtx.createGain();
              conv.connect(mix); mix.connect(out);
              fxNodeIn = offCtx.createGain(); fxNodeIn.connect(conv); fxNodeIn.connect(dry); dry.connect(out); fxNodeOut = out;
            } else if (fxConfig.type === 'Distortion') {
              const ws = offCtx.createWaveShaper(); const curve = new Float32Array(400); const k = typeof p.amount === 'number' ? p.amount : 50;
              for(let i=0; i<400; i++) { const x = i * 2 / 400 - 1; curve[i] = (3 + k) * x * 20 * (Math.PI / 180) / (Math.PI + k * Math.abs(x)); }
              ws.curve = curve;
              const mix = offCtx.createGain(); mix.gain.value = p.mix; const dry = offCtx.createGain(); dry.gain.value = 1 - p.mix; const out = offCtx.createGain();
              ws.connect(mix); mix.connect(out);
              fxNodeIn = offCtx.createGain(); fxNodeIn.connect(ws); fxNodeIn.connect(dry); dry.connect(out); fxNodeOut = out;
            }
            if (fxNodeIn && fxNodeOut) { currentNode.connect(fxNodeIn); currentNode = fxNodeOut; }
          });
        }
        currentNode.connect(faderGain); faderGain.connect(panner); panner.connect(offMasterPan);
        offTrackInputs[track.id] = inputGain;
      });

      clips.forEach(clip => {
        const track = tracks.find(t => t.id === clip.trackId);
        if (!track || track.muted || clip.isRecording) return;
        const dest = offTrackInputs[track.id];
        
        if (clip.type === 'midi' && clip.notes) {
          clip.notes.forEach(note => {
            const noteProjectTime = clip.startTime - (clip.offset || 0) + note.start;
            if (noteProjectTime < clip.startTime || noteProjectTime >= clip.startTime + clip.duration) return; 
            playInstrument(note, noteProjectTime, note.duration, track, offCtx, dest);
          });
        } else if (clip.type === 'audio' && clip.buffer) {
          playAudioBuffer(clip.buffer, clip.startTime, clip.offset || 0, clip.duration, offCtx, dest, clip.normalized);
        }
      });

      const renderedBuffer = await offCtx.startRendering();
      const wavBlob = audioBufferToWav(renderedBuffer);
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a'); a.href = url; a.download = `audyushki_export_${Date.now()}.wav`; a.click();
      showToast('Экспорт завершен успешно!');
    } catch (e) { console.error(e); showToast('Ошибка экспорта!'); } finally { setIsExporting(false); }
  };

  const handleNewProject = () => {
    setCustomDialog({
      type: 'confirm', message: 'Очистить проект? Все несохраненные данные будут потеряны.',
      onConfirm: () => { stopPlayback(); setTracks(DEFAULT_TRACKS); setClips([]); setMaster({ volume: 0.8, pan: 0 }); setPlayheadTime(0); showToast('Создан новый проект'); }
    });
  };

  const saveProject = async () => {
    setIsProcessingProject(true);
    try {
      const safeClips = await Promise.all(clips.map(async c => {
        const copy = { ...c };
        if (copy.buffer) { const wavBlob = audioBufferToWav(copy.buffer); copy.audioData = await blobToBase64(wavBlob); delete copy.buffer; }
        return copy;
      }));
      const projectData = { tracks, clips: safeClips, master };
      const blob = new Blob([JSON.stringify(projectData)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'audyushki-project.json'; a.click();
      showToast('Проект успешно сохранен');
    } catch (e) { showToast('Ошибка сохранения проекта'); }
    setIsProcessingProject(false);
  };

  const loadProject = (e) => {
    const file = e.target.files[0]; if (!file) return;
    setIsProcessingProject(true);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (data.tracks && data.clips) {
          const ctx = getAudioCtx();
          const restoredClips = await Promise.all(data.clips.map(async c => {
            if (c.audioData) {
              try { const res = await fetch(c.audioData); const arrayBuffer = await res.arrayBuffer(); c.buffer = await ctx.decodeAudioData(arrayBuffer); delete c.audioData; } catch(err) {}
            }
            return c;
          }));
          setTracks(data.tracks); setClips(restoredClips); if(data.master) setMaster(data.master);
          showToast('Проект загружен');
        }
      } catch (err) { showToast('Ошибка чтения файла'); }
      setIsProcessingProject(false);
    };
    reader.readAsText(file); e.target.value = null;
  };

  const handleDragOver = (e) => { e.preventDefault(); setIsDraggingFile(true); };
  const handleDragLeave = () => setIsDraggingFile(false);
  const handleDrop = async (e) => {
    e.preventDefault(); setIsDraggingFile(false);
    const file = e.dataTransfer.files[0];
    if (!file || !file.type.startsWith('audio/')) return showToast('Пожалуйста, перетащите аудиофайл (mp3, wav)');
    if (!tracksContainerRef.current) return;
    const rect = tracksContainerRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left; const yOffset = e.clientY - rect.top;
    
    let dropTime = clickX / zoomX; if (snapToGrid) dropTime = Math.floor(dropTime / GRID_SIZE) * GRID_SIZE;
    const trackIndex = Math.floor(yOffset / zoomY);
    if (trackIndex < 0 || trackIndex >= tracks.length) return;
    const targetTrack = tracks[trackIndex];
    if (targetTrack.type !== 'audio') return showToast('Аудиофайлы можно кидать только на Аудио дорожки!');

    try {
      showToast(`Загрузка ${file.name}...`);
      const ctx = getAudioCtx(); const arrayBuffer = await file.arrayBuffer(); const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      const newClip = { id: `c_${Date.now()}`, trackId: targetTrack.id, name: file.name, startTime: dropTime, duration: audioBuffer.duration, offset: 0, type: 'audio', buffer: audioBuffer, normalized: false };
      setClips(prev => [...prev, newClip]); showToast('Файл успешно загружен');
    } catch (err) { showToast('Ошибка при чтении аудиофайла'); }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT') return; 
      if (e.code === 'Space') { e.preventDefault(); togglePlayback(); }
      else if (e.code === 'Delete' || e.code === 'Backspace') { if (selectedClipId) setClips(prev => prev.filter(c => c.id !== selectedClipId)); }
      else if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyC' && selectedClipId) { const clip = clipsRef.current.find(c => c.id === selectedClipId); if (clip) { setClipboard(clip); showToast('Клип скопирован'); } } 
        else if (e.code === 'KeyX' && selectedClipId) { const clip = clipsRef.current.find(c => c.id === selectedClipId); if (clip) { setClipboard(clip); setClips(prev => prev.filter(c => c.id !== selectedClipId)); showToast('Клип вырезан'); } } 
        else if (e.code === 'KeyV' && clipboard) { setClips(prev => [...prev, { ...clipboard, id: `c_${Date.now()}`, startTime: playheadTime }]); showToast('Клип вставлен'); }
      }
    };
    window.addEventListener('keydown', handleKeyDown); return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, isRecording, selectedClipId, clipboard, playheadTime]);

  useEffect(() => {
    const handleClickOutside = () => { setContextMenu(null); setTrackContextMenu(null); setActiveMenu(null); setIconPickerTrackId(null); setShowAddTrackMenu(false); setShowInputMenu(null); };
    window.addEventListener('click', handleClickOutside); window.addEventListener('contextmenu', handleClickOutside);
    return () => { window.removeEventListener('click', handleClickOutside); window.removeEventListener('contextmenu', handleClickOutside); };
  }, []);

  useEffect(() => {
    const handleGlobalMouseMove = (e) => {
      if (!dragState) return;
      if (dragState.type === 'clip') {
        const deltaX = e.clientX - dragState.startX; let newTime = Math.max(0, dragState.initialTime + (deltaX / zoomX));
        if (snapToGrid) newTime = Math.round(newTime / GRID_SIZE) * GRID_SIZE;
        let newTrackId = dragState.initialTrackId;
        if (tracksContainerRef.current) {
          const yOffset = e.clientY - tracksContainerRef.current.getBoundingClientRect().top;
          const trackIndex = Math.floor(yOffset / zoomY);
          if (trackIndex >= 0 && trackIndex < tracksRef.current.length) {
            const targetTrack = tracksRef.current[trackIndex]; const clipToMove = clipsRef.current.find(c => c.id === dragState.id);
            if (clipToMove && ((clipToMove.type === 'midi' && targetTrack.type === 'instrument') || (clipToMove.type !== 'midi' && targetTrack.type === 'audio'))) { newTrackId = targetTrack.id; }
          }
        }
        setClips(prev => prev.map(c => c.id === dragState.id ? { ...c, startTime: newTime, trackId: newTrackId } : c));
      } 
      else if (dragState.type === 'resize-right') {
        let newDur = Math.max(0.25, dragState.initialDuration + ((e.clientX - dragState.startX) / zoomX));
        if (snapToGrid) newDur = Math.round(newDur / GRID_SIZE) * GRID_SIZE;
        setClips(prev => prev.map(c => c.id === dragState.id ? { ...c, duration: newDur } : c));
      }
      else if (dragState.type === 'resize-left') {
        let dt = (e.clientX - dragState.startX) / zoomX; if (snapToGrid) dt = Math.round(dt / GRID_SIZE) * GRID_SIZE;
        let nStart = dragState.initialTime + dt; let nOff = dragState.initialOffset + dt; let nDur = dragState.initialDuration - dt;
        if (nOff < 0) { dt = -dragState.initialOffset; nStart = dragState.initialTime + dt; nOff = 0; nDur = dragState.initialDuration - dt; }
        if (nDur >= 0.25) setClips(prev => prev.map(c => c.id === dragState.id ? { ...c, startTime: nStart, duration: nDur, offset: nOff } : c));
      }
      else if (dragState.type === 'move-note') {
        let nStart = Math.max(0, dragState.initialStart + ((e.clientX - dragState.startX) / PR_ZOOM_X));
        if (snapToGrid) nStart = Math.round(nStart / GRID_SIZE) * GRID_SIZE;
        let newPitch = dragState.initialNote + Math.round(-(e.clientY - dragState.startY) / 24); 
        setClips(prev => prev.map(c => c.id === dragState.clipId ? { ...c, notes: c.notes.map(n => n.id === dragState.noteId ? { ...n, start: nStart, note: newPitch } : n) } : c));
      }
      else if (dragState.type === 'resize-note') {
        let newDur = Math.max(0.125, dragState.initialDuration + ((e.clientX - dragState.startX) / PR_ZOOM_X));
        if (snapToGrid) newDur = Math.round(newDur / GRID_SIZE) * GRID_SIZE;
        setClips(prev => prev.map(c => c.id === dragState.clipId ? { ...c, notes: c.notes.map(n => n.id === dragState.noteId ? { ...n, duration: newDur } : n) } : c));
      }
      else if (dragState.type === 'synth-modal') setSynthPos({ x: dragState.initialX + (e.clientX - dragState.startX), y: dragState.initialY + (e.clientY - dragState.startY) });
      else if (dragState.type === 'fx-modal') setFxEditor(prev => prev ? { ...prev, pos: { x: dragState.initialX + (e.clientX - dragState.startX), y: dragState.initialY + (e.clientY - dragState.startY) } } : prev);
      else if (dragState.type === 'playhead') {
        const refToUse = dragState.isPianoRoll ? prTimelineRef : timelineRef;
        if (!refToUse.current) return;
        let nTime = Math.max(0, (e.clientX - refToUse.current.getBoundingClientRect().left) / (dragState.isPianoRoll ? PR_ZOOM_X : zoomX));
        if (dragState.isPianoRoll) { const clip = clipsRef.current.find(c => c.id === selectedClipIdRef.current); if (clip) nTime = clip.startTime + nTime - (clip.offset || 0); }
        if (snapToGrid) nTime = Math.round(nTime / GRID_SIZE) * GRID_SIZE;
        setPlayheadTime(nTime);
      }
    };
    const handleGlobalMouseUp = () => setDragState(null);
    if (dragState) { window.addEventListener('mousemove', handleGlobalMouseMove); window.addEventListener('mouseup', handleGlobalMouseUp); }
    return () => { window.removeEventListener('mousemove', handleGlobalMouseMove); window.removeEventListener('mouseup', handleGlobalMouseUp); };
  }, [dragState, zoomX, snapToGrid, zoomY]);

  const handleTimelineClick = (e, trackId) => {
    if (dragState || isPlaying || isRecording) return; 
    let clickedTime = (e.clientX - e.currentTarget.getBoundingClientRect().left) / zoomX;
    if (snapToGrid) clickedTime = Math.floor(clickedTime / GRID_SIZE) * GRID_SIZE;
    if (activeTool === 'pencil') {
      const track = tracks.find(t => t.id === trackId);
      setClips([...clips, { id: `c_${Date.now()}`, trackId, name: track.type === 'instrument' ? 'MIDI Clip' : 'Audio Item', startTime: clickedTime, duration: 2, offset: 0, type: track.type === 'instrument' ? 'midi' : 'audio', notes: [] }]);
    }
  };

  const handleClipMouseDown = (e, clip) => {
    e.stopPropagation(); setSelectedClipId(clip.id);
    if (e.button === 2) return; 
    if (activeTool === 'scissors') setClips(clips.filter(c => c.id !== clip.id));
    else if (activeTool === 'pointer') setDragState({ type: 'clip', id: clip.id, startX: e.clientX, startY: e.clientY, initialTime: clip.startTime, initialTrackId: clip.trackId });
  };

  const handleResizeDown = (e, clip, direction) => { e.stopPropagation(); setSelectedClipId(clip.id); setDragState({ type: `resize-${direction}`, id: clip.id, startX: e.clientX, initialTime: clip.startTime, initialDuration: clip.duration, initialOffset: clip.offset || 0 }); };
  const handleClipDoubleClick = (e, clip) => { e.stopPropagation(); if (clip.type === 'midi') { setBottomView('pianoroll'); setSelectedClipId(clip.id); } };
  const handleClipContextMenu = (e, clip) => { e.preventDefault(); e.stopPropagation(); setSelectedClipId(clip.id); setContextMenu({ x: e.clientX, y: e.clientY, clipId: clip.id }); };
  const handleTrackContextMenu = (e, track) => { e.preventDefault(); e.stopPropagation(); setTrackContextMenu({ x: e.clientX, y: e.clientY, trackId: track.id }); };

  const handleRulerMouseDown = (e, isPianoRoll = false) => {
    if (isPlaying) stopPlayback();
    const refToUse = isPianoRoll ? prTimelineRef : timelineRef;
    if (!refToUse.current) return;
    let time = (e.clientX - refToUse.current.getBoundingClientRect().left) / (isPianoRoll ? PR_ZOOM_X : zoomX);
    if (isPianoRoll) { const clip = clips.find(c => c.id === selectedClipId); if (clip) time = clip.startTime + time - (clip.offset || 0); }
    if (time < 0) time = 0; if (snapToGrid) time = Math.floor(time / GRID_SIZE) * GRID_SIZE;
    setPlayheadTime(time); setDragState({ type: 'playhead', startX: e.clientX, isPianoRoll });
  };

  const updateTrack = (id, updates) => setTracks(tracks.map(t => t.id === id ? { ...t, ...updates } : t));
  const updateSynthParam = (trackId, param, value) => setTracks(tracks.map(t => t.id === trackId ? { ...t, params: { ...t.params, [param]: value } } : t));
  const addFx = (trackId, type) => setTracks(tracks.map(t => t.id === trackId ? { ...t, fx: [...(t.fx||[]), { id: `fx_${Date.now()}`, type, enabled: true, params: {...FX_TYPES[type].params} }] } : t));
  const removeFx = (trackId, fxId) => setTracks(tracks.map(t => t.id === trackId ? { ...t, fx: t.fx.filter(f => f.id !== fxId) } : t));
  const updateFxParam = (trackId, fxId, param, value) => setTracks(tracks.map(t => t.id === trackId ? { ...t, fx: t.fx.map(f => f.id === fxId ? { ...f, params: { ...f.params, [param]: value } } : f) } : t));

  const PianoRollView = () => {
    const clip = clips.find(c => c.id === selectedClipId);
    if (!clip || clip.type !== 'midi') return <div className={`p-4 flex-1 flex items-center justify-center ${c.textFaint}`}>Выберите MIDI клип</div>;

    const keys = Array.from({length: 25}, (_, i) => 72 - i); 
    const rowHeight = 24;

    const addNote = (e, pitch) => {
      e.stopPropagation();
      let start = (e.clientX - e.currentTarget.getBoundingClientRect().left) / PR_ZOOM_X;
      if (snapToGrid) start = Math.floor(start / GRID_SIZE) * GRID_SIZE;
      const note = { id: `n_${Date.now()}`, note: pitch, start, duration: 0.5 };
      setClips(prev => prev.map(c => c.id === clip.id ? { ...c, notes: [...c.notes, note] } : c));
      
      initAudio(); 
      const dest = trackInputGainsRef.current[clip.trackId];
      if (dest) {
         const track = tracksRef.current.find(t=>t.id===clip.trackId);
         const nodes = playInstrument(note, audioCtxRef.current.currentTime, 0.5, track, audioCtxRef.current, dest);
         setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
      }
    };

    let localPlayhead = playheadTime - clip.startTime + (clip.offset || 0);

    return (
      <div className={`flex-1 flex flex-col relative overflow-hidden ${c.bgMain}`} onClick={(e) => e.stopPropagation()}>
        <div className={`flex-none h-6 ${c.bgElement} border-b ${c.border} flex`}>
          <div className={`w-16 border-r ${c.border} flex-none`}></div>
          <div className="flex-1 relative cursor-text overflow-hidden" ref={prTimelineRef} onMouseDown={(e) => handleRulerMouseDown(e, true)}>
            <div className="absolute top-0 bottom-0 left-0" style={{ width: `${clip.duration * PR_ZOOM_X}px` }}>
              {Array.from({ length: Math.ceil(clip.duration) + 1 }).map((_, i) => (
                <div key={i} className={`absolute h-full border-l ${c.border} pl-1 text-[9px] ${c.textFaint} font-mono pointer-events-none`} style={{ left: `${i * PR_ZOOM_X}px` }}>{i}s</div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 flex overflow-auto relative">
          <div className={`w-16 ${c.bgPanel} border-r ${c.border} z-10 flex flex-col sticky left-0`}>
            {keys.map(k => {
              const isBlack = [1, 3, 6, 8, 10].includes(k % 12);
              const keyBg = theme === 'dark' ? (isBlack ? 'bg-zinc-900 text-zinc-500' : 'bg-zinc-200 text-zinc-800') : (isBlack ? 'bg-zinc-800 text-zinc-400' : 'bg-white text-zinc-800');
              return (
                <div key={k} onMouseDown={() => { 
                   initAudio(); const dest = trackInputGainsRef.current[clip.trackId];
                   if (dest) {
                      const nodes = playInstrument({note: k}, audioCtxRef.current.currentTime, 0.5, tracksRef.current.find(t=>t.id===clip.trackId), audioCtxRef.current, dest);
                      setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
                   }
                }}
                     className={`flex-none border-b ${c.border} flex items-center justify-end px-1 text-[8px] font-bold cursor-pointer hover:brightness-110 active:brightness-90 ${keyBg}`} style={{ height: `${rowHeight}px`}}>
                  {getNoteName(k)}
                </div>
              );
            })}
          </div>
          
          <div className="flex-1 relative" style={{ minWidth: `${clip.duration * PR_ZOOM_X}px`, height: `${keys.length * rowHeight}px` }}>
            {keys.map((k, i) => (
              <div key={k} className={`absolute w-full border-b ${c.border} ${[1, 3, 6, 8, 10].includes(k % 12) ? 'bg-black/[0.03]' : ''}`} style={{ top: `${i * rowHeight}px`, height: `${rowHeight}px` }} onClick={(e) => addNote(e, k)}></div>
            ))}
            {Array.from({ length: Math.ceil(clip.duration * (1 / GRID_SIZE)) }).map((_, i) => (
              <div key={i} className={`absolute top-0 bottom-0 border-l ${c.border} pointer-events-none`} style={{ left: `${i * (PR_ZOOM_X * GRID_SIZE)}px` }}></div>
            ))}

            {clip.notes?.map(note => {
              const topIndex = keys.indexOf(note.note);
              if (topIndex === -1) return null;
              return (
                <div key={note.id} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setClips(prev => prev.map(c => c.id === clip.id ? { ...c, notes: c.notes.filter(n => n.id !== note.id) } : c)); }}
                     onMouseDown={(e) => { 
                       e.stopPropagation(); setSelectedClipId(clip.id); initAudio(); 
                       const dest = trackInputGainsRef.current[clip.trackId];
                       if (dest) {
                          const nodes = playInstrument(note, audioCtxRef.current.currentTime, 0.5, tracksRef.current.find(t=>t.id===clip.trackId), audioCtxRef.current, dest);
                          setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
                       }
                       setDragState({ type: 'move-note', clipId: clip.id, noteId: note.id, startX: e.clientX, startY: e.clientY, initialStart: note.start, initialNote: note.note }); 
                     }}
                     className="absolute mt-0.5 bg-blue-500 rounded border border-blue-300 shadow hover:bg-blue-400 cursor-grab active:cursor-grabbing flex items-center px-1 overflow-hidden"
                     style={{ left: `${note.start * PR_ZOOM_X}px`, top: `${topIndex * rowHeight}px`, width: `${note.duration * PR_ZOOM_X}px`, height: `${rowHeight - 2}px` }}>
                   <span className="text-[8px] text-white/90 font-bold pointer-events-none absolute left-1">{getNoteName(note.note)}</span>
                   <div className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40" onMouseDown={(e) => { e.stopPropagation(); setSelectedClipId(clip.id); setDragState({ type: 'resize-note', clipId: clip.id, noteId: note.id, startX: e.clientX, initialDuration: note.duration }); }} />
                </div>
              );
            })}
            
            {localPlayhead >= 0 && localPlayhead <= clip.duration && (
              <div className="absolute top-0 bottom-0 w-px bg-emerald-500 z-30 pointer-events-none" style={{ left: `${localPlayhead * PR_ZOOM_X}px` }} />
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`flex flex-col h-screen ${c.bgMain} ${c.textMain} font-sans select-none overflow-hidden`} onClick={() => setSelectedClipId(null)}>
      <input type="file" ref={fileInputRef} className="hidden" accept=".json" onChange={loadProject} />
      
      {toastMessage && <div className="fixed bottom-4 right-4 bg-blue-600 border border-blue-500 text-white px-4 py-2 rounded shadow-xl z-50 animate-bounce">{toastMessage}</div>}

      {customDialog && (
        <div className="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center backdrop-blur-sm">
          <div className={`${c.bgElement} border ${c.border} p-6 rounded-xl w-96 shadow-2xl`}>
            <h3 className="font-bold text-lg mb-4">{customDialog.message}</h3>
            {customDialog.type === 'prompt' && (
              <input autoFocus defaultValue={customDialog.defaultValue} className={`w-full p-2 mb-4 rounded ${c.inputBg} ${c.textMain} outline-none border border-blue-500`}
                onKeyDown={e => { if (e.key === 'Enter') { customDialog.onConfirm(e.currentTarget.value); setCustomDialog(null); } }} id="prompt-input" />
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setCustomDialog(null)} className={`px-4 py-2 rounded ${c.bgHover}`}>Отмена</button>
              <button onClick={() => { const val = customDialog.type === 'prompt' ? document.getElementById('prompt-input').value : true; customDialog.onConfirm(val); setCustomDialog(null); }} className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-500">ОК</button>
            </div>
          </div>
        </div>
      )}

      {isDraggingFile && (
        <div className="fixed inset-0 bg-blue-500/20 backdrop-blur-sm border-4 border-dashed border-blue-500 z-50 flex items-center justify-center pointer-events-none">
          <div className={`${c.bgElement} p-6 rounded-2xl shadow-2xl flex flex-col items-center gap-4`}><UploadCloud className="w-16 h-16 text-blue-500 animate-pulse" /><span className={`text-xl font-bold ${c.textMain} tracking-widest`}>БРОСАЙ АУДИОФАЙЛ СЮДА</span></div>
        </div>
      )}

      {isProcessingProject && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-[#18181b] border border-[#27272a] p-8 rounded-xl flex flex-col items-center gap-4 shadow-2xl"><Loader2 className="w-10 h-10 text-blue-500 animate-spin" /><span className="text-white font-bold tracking-widest">ОБРАБОТКА ПРОЕКТА...</span></div>
        </div>
      )}

      {isExporting && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-[#18181b] border border-[#27272a] p-8 rounded-xl flex flex-col items-center gap-4 shadow-2xl"><Activity className="w-10 h-10 text-blue-500 animate-spin" /><span className="text-white font-bold tracking-widest">РЕНДЕРИНГ АУДИО (WAV)...</span></div>
        </div>
      )}

      {/* ПЛАВАЮЩИЕ ОКНА */}
      {fxEditor && (() => {
        const tr = tracks.find(t => t.id === fxEditor.trackId);
        const fx = tr?.fx?.find(f => f.id === fxEditor.fxId);
        if (!tr || !fx) return null;
        return (
          <div className={`fixed z-[${activeWindowFocus === 'fx' ? 90 : 80}] rounded-xl w-80 shadow-2xl text-zinc-100 flex flex-col bg-[#18181b] border border-[#27272a]`}
               style={{ left: fxEditor.pos?.x, top: fxEditor.pos?.y }} onMouseDown={() => setActiveWindowFocus('fx')}>
            <div className="p-3 border-b border-[#27272a] bg-white/5 cursor-move flex justify-between items-center"
                 onMouseDown={(e) => setDragState({ type: 'fx-modal', startX: e.clientX, startY: e.clientY, initialX: fxEditor.pos?.x, initialY: fxEditor.pos?.y })}>
              <h2 className="text-sm font-bold text-blue-400 flex items-center gap-2"><Sliders className="w-4 h-4"/> {FX_TYPES[fx.type].name}</h2>
              <button onClick={() => setFxEditor(null)} className="text-zinc-500 hover:text-white"><X className="w-4 h-4"/></button>
            </div>
            <div className="p-5 space-y-4">
               {Object.keys(fx.params).map(pKey => {
                 let min = 0, max = 1, step = 0.01;
                 if (pKey === 'low' || pKey === 'mid' || pKey === 'high') { min = -15; max = 15; step = 0.5; }
                 if (pKey === 'threshold') { min = -60; max = 0; step = 1; }
                 if (pKey === 'ratio') { min = 1; max = 20; step = 0.5; }
                 if (pKey === 'time') { min = 0; max = 5; step = 0.1; }
                 if (pKey === 'amount') { min = 1; max = 200; step = 1; }
                 return (
                   <div key={pKey}>
                     <label className="text-[10px] text-zinc-400 flex justify-between mb-1 uppercase"><span>{pKey}</span> <span>{fx.params[pKey]}</span></label>
                     <input type="range" min={min} max={max} step={step} value={fx.params[pKey]} onChange={(e) => updateFxParam(tr.id, fx.id, pKey, parseFloat(e.target.value))} className="w-full h-1.5 bg-zinc-800 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full cursor-pointer" />
                   </div>
                 );
               })}
               {FX_TYPES[fx.type].isMock && <div className="text-xs text-yellow-500 text-center mt-2 border border-yellow-500/20 p-2 rounded">UI интерфейс. Модуль в разработке.</div>}
            </div>
          </div>
        );
      })()}

      {synthEditorTrackId && (() => {
        const tr = tracks.find(t => t.id === synthEditorTrackId);
        if(!tr) return null;
        return (
          <div className={`fixed z-[${activeWindowFocus === 'synth' ? 90 : 80}] rounded-xl w-[500px] shadow-2xl text-zinc-100 flex flex-col`}
               style={{ left: synthPos.x, top: synthPos.y, backgroundColor: tr.instrument === 'gitarochka' ? '#2a1b14' : '#18181b', borderColor: tr.instrument === 'gitarochka' ? '#4a3219' : '#27272a', borderWidth: 1 }}
               onMouseDown={() => setActiveWindowFocus('synth')}>
            <div className={`p-3 border-b cursor-move flex justify-between items-center ${tr.instrument === 'gitarochka' ? 'border-[#4a3219] bg-black/20' : 'border-[#27272a] bg-white/5'}`}
                 onMouseDown={(e) => setDragState({ type: 'synth-modal', startX: e.clientX, startY: e.clientY, initialX: synthPos.x, initialY: synthPos.y })}>
              <h2 className={`text-sm font-bold flex items-center gap-2 ${tr.instrument === 'gitarochka' ? 'text-orange-400' : 'text-purple-400'}`}><Music className="w-4 h-4"/> Настройки: {tr.name}</h2>
              <button onClick={() => setSynthEditorTrackId(null)} className="text-zinc-500 hover:text-white"><X className="w-4 h-4"/></button>
            </div>
            <div className="p-5">
              {tr.instrument === 'gitarochka' ? (
                <div className="space-y-5 bg-[#38241a] p-5 rounded-lg border border-[#4a3219] shadow-inner">
                  <div><label className="text-xs text-orange-200 flex justify-between"><span>Damping (Глухость)</span> <span>{tr.params.damping} Hz</span></label><input type="range" min="500" max="10000" step="100" value={tr.params.damping} onChange={(e) => updateSynthParam(tr.id, 'damping', parseFloat(e.target.value))} className="w-full h-1 bg-black/50 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-orange-500 [&::-webkit-slider-thumb]:rounded-full cursor-pointer mt-2" /></div>
                  <div><label className="text-xs text-orange-200 flex justify-between"><span>Feedback (Длительность)</span> <span>{tr.params.feedback}</span></label><input type="range" min="0.8" max="0.99" step="0.01" value={tr.params.feedback} onChange={(e) => updateSynthParam(tr.id, 'feedback', parseFloat(e.target.value))} className="w-full h-1 bg-black/50 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-orange-500 [&::-webkit-slider-thumb]:rounded-full cursor-pointer mt-2" /></div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-5">
                  <div className="space-y-4 bg-[#0e0e11] p-4 rounded border border-[#27272a]">
                    <h3 className="text-xs font-bold text-zinc-500 tracking-wider">ОСЦИЛЛЯТОРЫ</h3>
                    <div><label className="text-[10px] text-zinc-400 block mb-1">OSC 1</label><select value={tr.params.osc1} onChange={(e) => updateSynthParam(tr.id, 'osc1', e.target.value)} className="w-full bg-[#18181b] border border-[#27272a] rounded p-1 text-xs text-white"><option value="sawtooth">Sawtooth</option><option value="square">Square</option></select></div>
                    <div><label className="text-[10px] text-zinc-400 block mb-1">OSC 2</label><select value={tr.params.osc2} onChange={(e) => updateSynthParam(tr.id, 'osc2', e.target.value)} className="w-full bg-[#18181b] border border-[#27272a] rounded p-1 text-xs text-white"><option value="sawtooth">Sawtooth</option><option value="square">Square</option></select></div>
                    <div><label className="text-[10px] text-zinc-400 block mb-1">Cutoff ({tr.params.cutoff}Hz)</label><input type="range" min="100" max="5000" value={tr.params.cutoff} onChange={(e) => updateSynthParam(tr.id, 'cutoff', parseFloat(e.target.value))} className="w-full h-1 bg-zinc-800 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:rounded-full cursor-pointer" /></div>
                  </div>
                  <div className="space-y-4 bg-[#0e0e11] p-4 rounded border border-[#27272a]">
                    <h3 className="text-xs font-bold text-zinc-500 tracking-wider">ADSR</h3>
                    <div><label className="text-[10px] text-zinc-400 flex justify-between"><span>Attack</span></label><input type="range" min="0.01" max="2" step="0.01" value={tr.params.attack} onChange={(e) => updateSynthParam(tr.id, 'attack', parseFloat(e.target.value))} className="w-full h-1 bg-zinc-800 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:rounded-full cursor-pointer" /></div>
                    <div><label className="text-[10px] text-zinc-400 flex justify-between"><span>Decay</span></label><input type="range" min="0.01" max="2" step="0.01" value={tr.params.decay} onChange={(e) => updateSynthParam(tr.id, 'decay', parseFloat(e.target.value))} className="w-full h-1 bg-zinc-800 rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-purple-400 [&::-webkit-slider-thumb]:rounded-full cursor-pointer" /></div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ВЕРХНЕЕ МЕНЮ */}
      <div className={`h-[40px] shrink-0 flex items-center px-4 ${c.bgPanel} border-b ${c.border} z-40 gap-4`}>
        <div className="flex items-center gap-2 mr-4 shrink-0"><span className={`font-bold text-sm tracking-widest ${c.textMain}`}>LIVE DAW</span></div>
        <div className="flex items-center gap-1">
          <div className="relative">
            <button onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === 'file' ? null : 'file'); }} className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${activeMenu === 'file' ? c.bgElement + ' ' + c.textMain : c.textMuted + ' ' + c.bgHover}`}>Файл <ChevronDown className="w-3 h-3" /></button>
            {activeMenu === 'file' && (
              <div className={`absolute top-full left-0 mt-1 w-56 ${c.bgElement} border ${c.border} rounded-md shadow-xl py-1 z-50`}>
                <button onClick={() => { setActiveMenu(null); handleNewProject(); }} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} text-blue-500`}><FilePlus className="w-4 h-4" /> Новый проект</button>
                <div className={`h-px ${c.border} border-t my-1`}></div>
                <button onClick={() => { setActiveMenu(null); saveProject(); }} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} text-blue-500`}><Save className="w-4 h-4" /> Сохранить проект</button>
                <button onClick={() => { setActiveMenu(null); fileInputRef.current?.click(); }} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} text-blue-500`}><FolderOpen className="w-4 h-4" /> Открыть проект</button>
                <div className={`h-px ${c.border} border-t my-1`}></div>
                <button onClick={() => { setActiveMenu(null); handleExport(); }} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} text-blue-500`}><Download className="w-4 h-4" /> Экспорт (WAV)</button>
              </div>
            )}
          </div>
          <div className="relative">
            <button onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === 'settings' ? null : 'settings'); }} className={`px-3 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors ${activeMenu === 'settings' ? c.bgElement + ' ' + c.textMain : c.textMuted + ' ' + c.bgHover}`}>Настройки <ChevronDown className="w-3 h-3" /></button>
            {activeMenu === 'settings' && (
              <div className={`absolute top-full left-0 mt-1 w-56 ${c.bgElement} border ${c.border} rounded-md shadow-xl py-1 z-50`}><button onClick={() => { setActiveMenu(null); openAudioSettings(); }} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} text-blue-500`}><Speaker className="w-4 h-4" /> Аудио</button></div>
            )}
          </div>
        </div>

        <div className={`flex items-center ${c.bgElement} rounded-md border ${c.border} p-0.5 ml-8`}>
          <button onClick={togglePlayback} className={`flex items-center justify-center w-8 h-7 rounded transition-all ${isPlaying && !isRecording ? 'bg-blue-600 text-white shadow-[0_0_15px_rgba(37,99,235,0.5)]' : `${c.bgHover} ${c.textFaint} hover:text-blue-500`}`}>{isPlaying ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}</button>
          <div className={`w-px h-4 ${c.border} mx-1`}></div>
          <button onClick={toggleRecord} className={`flex items-center justify-center w-8 h-7 rounded transition-all ${isRecording ? 'bg-red-600 text-white shadow-[0_0_15px_rgba(220,38,38,0.5)] animate-pulse' : `${c.bgHover} ${c.textFaint} hover:text-red-500`}`}><Circle className="w-3 h-3 fill-current" /></button>
        </div>
        <div className={`px-3 py-1 ${c.bgMain} border ${c.border} rounded font-mono text-xs tracking-wider text-blue-500 ml-2`}>{playheadTime.toFixed(2)}S</div>
        <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className={`ml-auto p-1.5 rounded-full ${c.bgHover} transition-colors`}>{theme === 'dark' ? <Sun className="w-4 h-4 text-yellow-500" /> : <Moon className="w-4 h-4 text-blue-600" />}</button>
      </div>

      {/* TOOLBAR */}
      <div className={`h-[40px] shrink-0 flex items-center px-4 ${c.bgElement} border-b ${c.border} z-20 gap-4`} onClick={(e) => e.stopPropagation()}>
        <div className={`flex items-center ${c.bgMain} rounded border ${c.border} p-0.5`}>
          <button onClick={() => setActiveTool('pointer')} className={`p-1.5 rounded ${activeTool === 'pointer' ? 'bg-blue-600 text-white' : `${c.textFaint} hover:text-blue-500`}`}><MousePointer2 className="w-4 h-4" /></button>
          <button onClick={() => setActiveTool('pencil')} className={`p-1.5 rounded ${activeTool === 'pencil' ? 'bg-blue-600 text-white' : `${c.textFaint} hover:text-blue-500`}`}><Pencil className="w-4 h-4" /></button>
          <button onClick={() => setActiveTool('scissors')} className={`p-1.5 rounded ${activeTool === 'scissors' ? 'bg-blue-600 text-white' : `${c.textFaint} hover:text-blue-500`}`}><Scissors className="w-4 h-4" /></button>
        </div>
        <button onClick={() => setSnapToGrid(!snapToGrid)} className={`flex items-center gap-2 px-3 py-1.5 rounded border text-xs font-bold transition-colors ${snapToGrid ? 'bg-blue-600/10 border-blue-500/50 text-blue-500' : `${c.bgMain} ${c.border} ${c.textFaint} hover:text-blue-500`}`}><Magnet className="w-3 h-3" /> SNAP</button>
        <div className={`flex items-center gap-3 ml-auto text-xs font-semibold ${c.textMuted} tracking-wider`}><span className="flex items-center gap-2"><Clock className={`w-3 h-3 ${c.textFaint}`} /> ZOOM X:</span><input type="range" min="20" max="200" value={zoomX} onChange={(e) => setZoomX(Number(e.target.value))} className={`w-24 h-1.5 ${c.inputBg} rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-full`} /></div>
        <div className={`flex ${c.bgMain} rounded border ${c.border} overflow-hidden ml-4`}>
          <button onClick={() => setBottomView(bottomView === 'mixer' ? null : 'mixer')} className={`px-3 py-1.5 text-xs font-bold transition-colors border-r ${c.border} flex items-center gap-2 ${bottomView === 'mixer' ? 'bg-blue-600 text-white' : `${c.textFaint} ${c.bgHover}`}`}><Sliders className="w-3 h-3"/> МИКШЕР</button>
          <button onClick={() => setBottomView(bottomView === 'pianoroll' ? null : 'pianoroll')} className={`px-3 py-1.5 text-xs font-bold transition-colors flex items-center gap-2 ${bottomView === 'pianoroll' ? 'bg-blue-600 text-white' : `${c.textFaint} ${c.bgHover}`}`}><Piano className="w-3 h-3"/> PIANO ROLL</button>
        </div>
      </div>

      {/* ОСНОВНАЯ РАБОЧАЯ ЗОНА */}
      <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden" id="main-workspace">
        <div className="flex-1 flex overflow-y-auto hidden-scrollbar" id="timeline-wrapper">
          <div className={`w-[260px] flex-shrink-0 ${c.bgPanel} border-r ${c.border} z-20 sticky left-0`}>
            <div className={`h-8 sticky top-0 ${c.bgElement} border-b ${c.border} flex items-center px-4 text-[10px] ${c.textFaint} font-bold tracking-widest z-30`}>ТРЕКИ</div>
            {tracks.map(track => {
              const Icon = ICONS_MAP[track.iconName] || Disc;
              return (
                <div key={track.id} onContextMenu={(e) => handleTrackContextMenu(e, track)} className={`border-b ${c.border} flex flex-col justify-center px-4 relative group`} style={{ height: `${zoomY}px` }}>
                  <div className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: track.color }} />
                  <div className="flex items-center justify-between w-full mb-1 pl-1">
                    <div className="flex items-center gap-3 relative">
                      <button onClick={(e) => { e.stopPropagation(); setIconPickerTrackId(track.id); }} className={`p-1 ${c.bgHover} rounded transition-colors relative`}><Icon className={`w-5 h-5 ${c.textFaint} group-hover:text-blue-500`} />
                        {iconPickerTrackId === track.id && (
                          <div className={`absolute top-full left-0 mt-1 ${c.bgElement} border ${c.border} p-2 rounded shadow-xl flex gap-2 z-50 w-max`}>
                            {Object.entries(ICONS_MAP).map(([name, Ico]) => <div key={name} onClick={(e) => { e.stopPropagation(); updateTrack(track.id, { iconName: name }); setIconPickerTrackId(null); }} className={`p-1.5 ${c.bgHover} rounded cursor-pointer`}><Ico className={`w-4 h-4 ${c.textSecondary} hover:text-blue-500`} /></div>)}
                          </div>
                        )}
                      </button>
                      <div className="flex flex-col cursor-text" onDoubleClick={() => setEditingTrackId(track.id)}>
                         <span className={`text-xs font-bold tracking-wider ${c.textSecondary} hover:text-blue-500`}>{track.name}</span>
                         <span className={`text-[9px] ${c.textMuted} flex items-center gap-1`}>{track.type === 'instrument' ? track.params?.name || 'Синт' : 'Аудио'}
                           {track.type === 'instrument' && <button onClick={(e) => { e.stopPropagation(); setSynthEditorTrackId(track.id); setActiveWindowFocus('synth'); }} className="hover:text-blue-500 ml-1"><Settings className="w-3 h-3"/></button>}
                         </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 pl-1">
                    <button onClick={() => updateTrack(track.id, { muted: !track.muted })} className={`w-6 h-5 rounded text-[9px] font-bold border ${track.muted ? 'bg-red-500 text-white border-red-500' : `${c.bgElement} ${c.border} ${c.textMuted}`}`}>M</button>
                    <button onClick={() => updateTrack(track.id, { solo: !track.solo })} className={`w-6 h-5 rounded text-[9px] font-bold border ${track.solo ? 'bg-yellow-500 text-white border-yellow-500' : `${c.bgElement} ${c.border} ${c.textMuted}`}`}>S</button>
                    {track.type === 'audio' && (
                      <div className="relative">
                        <button onClick={(e) => { e.stopPropagation(); setShowInputMenu(showInputMenu === track.id ? null : track.id); }} className={`w-6 h-5 rounded flex items-center justify-center border ${armedTrackId === track.id ? 'bg-red-500/20 text-red-500 border-red-500' : `${c.bgElement} ${c.border} ${c.textMuted}`}`}><Circle className="w-2.5 h-2.5 fill-current" /></button>
                        {showInputMenu === track.id && (
                          <div className={`absolute top-full left-0 mt-1 ${c.bgElement} border ${c.border} p-1 rounded shadow-xl z-50 w-max`}>
                            <div className={`text-[9px] ${c.textFaint} px-2 py-1 uppercase`}>Источник записи</div>
                            {(audioDevices.inputs.length > 0 ? audioDevices.inputs : [{deviceId: 'default', label: 'In 1 (Default)'}]).map((input, idx) => (
                              <div key={input.deviceId || idx} onClick={(e) => { e.stopPropagation(); setArmedTrackId(armedTrackId === track.id && selectedInputId === input.deviceId ? null : track.id); setSelectedInputId(input.deviceId); setShowInputMenu(null); }} className={`px-2 py-1.5 text-xs rounded cursor-pointer flex items-center gap-2 ${armedTrackId === track.id && selectedInputId === input.deviceId ? 'bg-red-500/20 text-red-500' : `${c.textSecondary} ${c.bgHover}`}`}>
                                {armedTrackId === track.id && selectedInputId === input.deviceId ? <Check className="w-3 h-3" /> : <div className="w-3" />}{input.label || `Вход ${idx + 1}`}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <input type="range" min="0" max="1" step="0.01" value={track.volume} onChange={(e) => updateTrack(track.id, { volume: parseFloat(e.target.value) })} className={`flex-1 ml-1 h-1 ${c.inputBg} rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2.5 [&::-webkit-slider-thumb]:h-2.5 [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full`} />
                  </div>
                </div>
              );
            })}
            <div className="relative mt-2 mx-4 pb-4">
              <button onClick={(e) => { e.stopPropagation(); setShowAddTrackMenu(!showAddTrackMenu); }} className={`w-full h-10 border border-dashed ${c.border} rounded-md text-[10px] font-bold tracking-wider ${c.textFaint} hover:text-blue-500 ${c.bgHover} flex items-center justify-center gap-2`}><Plus className="w-3 h-3" /> ДОБАВИТЬ ТРЕК</button>
              {showAddTrackMenu && (
                <div className={`absolute top-full left-0 mt-1 w-full ${c.bgElement} border ${c.border} rounded-md shadow-xl py-1 z-50`}>
                  <button onClick={() => handleAddTrack('audio')} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} hover:text-blue-500`}><FileAudio className="w-4 h-4"/> Аудио дорожка</button>
                  <div className={`h-px ${c.border} border-t my-1`}></div>
                  <button onClick={() => handleAddTrack('instrument', 'syntheluper')} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} hover:text-purple-500`}><Piano className="w-4 h-4 text-purple-500"/> Синтелупер</button>
                  <button onClick={() => handleAddTrack('instrument', 'gitarochka')} className={`w-full flex items-center gap-3 px-4 py-2 text-xs ${c.textSecondary} ${c.bgHover} hover:text-orange-500`}><Music className="w-4 h-4 text-orange-500"/> Гитарочка</button>
                </div>
              )}
            </div>
          </div>

          <div className={`flex-1 relative ${c.bgMain}`} ref={timelineRef} style={{ backgroundImage: `repeating-linear-gradient(to right, transparent, transparent calc(${zoomX * GRID_SIZE}px - 1px), rgba(150,150,150,0.05) calc(${zoomX * GRID_SIZE}px - 1px), rgba(150,150,150,0.05) ${zoomX * GRID_SIZE}px)` }}>
            <div className={`sticky top-0 absolute left-0 right-0 h-8 ${c.bgElement} border-b ${c.border} z-10 cursor-text`} onMouseDown={(e) => handleRulerMouseDown(e, false)}>
              <div style={{ width: `${TOTAL_SECONDS * zoomX}px` }}>
                 {Array.from({ length: TOTAL_SECONDS }).map((_, i) => <div key={i} className={`absolute h-full border-l ${c.border} pl-1 text-[10px] ${c.textFaint} font-mono pointer-events-none`} style={{ left: `${i * zoomX}px` }}>{i}s</div>)}
              </div>
            </div>
            <div className="absolute left-0 right-0 flex flex-col" ref={tracksContainerRef} style={{ top: '32px', width: `${TOTAL_SECONDS * zoomX}px` }}>
              {tracks.map((track) => (
                <div key={`lane-${track.id}`} className={`border-b ${c.border} relative transition-colors`} style={{ height: `${zoomY}px`, cursor: activeTool === 'pencil' ? 'crosshair' : 'default', backgroundColor: `${track.color}0D` }} onClick={(e) => handleTimelineClick(e, track.id)}>
                  {clips.filter(c => c.trackId === track.id).map(clip => {
                    const clipWidth = clip.duration * zoomX; const isSelected = selectedClipId === clip.id;
                    return (
                      <div key={clip.id} onMouseDown={(e) => handleClipMouseDown(e, clip)} onDoubleClick={(e) => handleClipDoubleClick(e, clip)} onContextMenu={(e) => handleClipContextMenu(e, clip)}
                        className={`absolute top-[10%] bottom-[10%] rounded overflow-hidden group shadow-md ${isSelected ? 'border-2 border-white z-10 brightness-110' : 'border border-black/10'} ${clip.isRecording ? 'bg-red-500/80' : ''} ${activeTool === 'pointer' ? 'cursor-grab active:cursor-grabbing' : ''}`}
                        style={{ left: `${clip.startTime * zoomX}px`, width: `${clipWidth}px`, backgroundColor: clip.isRecording ? undefined : `${track.color}E6` }}>
                        <div className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 z-20" onMouseDown={(e) => handleResizeDown(e, clip, 'left')} />
                        <div className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 z-20" onMouseDown={(e) => handleResizeDown(e, clip, 'right')} />
                        <span className="absolute top-1 left-2 text-[9px] font-bold text-white tracking-wider pointer-events-none drop-shadow-md truncate z-10">{clip.name}</span>
                        <div className="absolute top-0 left-0 right-0 bottom-0 flex items-center pt-2 px-1"><ClipWaveform clip={clip} width={clipWidth} height={zoomY * 0.8} /></div>
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
            <div className="absolute top-0 bottom-0 w-px bg-emerald-500 z-30 pointer-events-none shadow-[0_0_10px_rgba(16,185,129,0.8)]" style={{ left: `${playheadTime * zoomX}px` }}>
              <div className="absolute top-0 -left-[5px] w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] border-t-emerald-500 pointer-events-auto cursor-ew-resize" onMouseDown={(e) => handleRulerMouseDown(e, false)}></div>
            </div>
          </div>
        </div>

        {/* НИЖНЯЯ ПАНЕЛЬ (MIXER) */}
        {bottomView === 'mixer' && (
          <div className={`h-[40%] flex-none ${c.bgPanel} flex overflow-x-auto border-t ${c.border} p-4 gap-2 z-30 shadow-inner`} onClick={(e) => e.stopPropagation()}>
            {tracks.map(track => (
              <div key={`mixer-${track.id}`} className={`w-24 shrink-0 ${c.bgElement} border ${c.border} rounded-lg flex flex-col p-2 items-center`}>
                <div className="w-full mb-2">
                  <div className="text-[8px] space-y-1 w-full mb-1">
                    {track.fx?.map(f => (
                      <div key={f.id} className={`flex justify-between items-center px-1 rounded ${f.enabled ? 'bg-blue-600 text-white' : 'bg-zinc-700 text-zinc-400'}`}>
                         <span className="truncate flex-1 cursor-pointer" onClick={() => { setFxEditor({ trackId: track.id, fxId: f.id }); setActiveWindowFocus('fx'); }}>{FX_TYPES[f.type]?.name || f.type}</span>
                         <button onClick={(e) => { e.stopPropagation(); const newFx = track.fx.map(x => x.id === f.id ? {...x, enabled: !x.enabled} : x); updateTrack(track.id, {fx: newFx}); }} className="hover:text-blue-300 ml-1" title="Bypass"><Power className="w-2 h-2"/></button>
                         <button onClick={(e) => { e.stopPropagation(); removeFx(track.id, f.id); }} className="hover:text-red-300 ml-1" title="Удалить"><X className="w-2 h-2"/></button>
                      </div>
                    ))}
                  </div>
                  <div className="relative w-full">
                    <button onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu === `fx_${track.id}` ? null : `fx_${track.id}`); }} className={`w-full h-5 ${c.bgHover} border ${c.border} rounded flex items-center justify-center text-[8px] ${c.textFaint}`}>+ FX</button>
                    {activeMenu === `fx_${track.id}` && (
                      <div className={`absolute top-full left-0 mt-1 ${c.bgElement} border ${c.border} rounded shadow-xl z-50 w-28 text-[9px]`}>
                         {Object.keys(FX_TYPES).map(fxKey => (
                            <div key={fxKey} className={`px-2 py-1 ${c.bgHover} cursor-pointer flex justify-between`} onClick={() => { addFx(track.id, fxKey); setActiveMenu(null); }}>
                               {FX_TYPES[fxKey].name} {FX_TYPES[fxKey].isMock && <span className="text-yellow-500">*</span>}
                            </div>
                         ))}
                      </div>
                    )}
                  </div>
                </div>
                <button onClick={() => updateTrack(track.id, { mono: !track.mono })} className={`w-full py-0.5 rounded text-[8px] font-bold border mb-2 ${track.mono ? 'bg-purple-500/20 text-purple-400 border-purple-500/50' : `${c.bgHover} ${c.textFaint} ${c.border}`}`}>{track.mono ? 'MONO' : 'STEREO'}</button>
                <div className="w-full flex flex-col items-center mb-3"><span className={`text-[8px] ${c.textFaint} font-bold mb-1 mt-1`}>PAN</span><input type="range" min="-1" max="1" step="0.01" value={track.pan} onChange={(e) => updateTrack(track.id, { pan: parseFloat(e.target.value) })} className={`w-16 h-1 ${c.inputBg} rounded-full appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-blue-500 [&::-webkit-slider-thumb]:rounded-sm`} /></div>
                <div className="flex gap-1 w-full mb-3"><button onClick={() => updateTrack(track.id, { muted: !track.muted })} className={`flex-1 py-1 rounded text-[9px] font-bold border ${track.muted ? 'bg-red-500 text-white border-red-500' : `${c.bgHover} ${c.textMuted} ${c.border}`}`}>M</button><button onClick={() => updateTrack(track.id, { solo: !track.solo })} className={`flex-1 py-1 rounded text-[9px] font-bold border ${track.solo ? 'bg-yellow-500 text-white border-yellow-500' : `${c.bgHover} ${c.textMuted} ${c.border}`}`}>S</button></div>
                
                <div className="flex-1 w-full flex justify-center relative py-4 min-h-[100px]">
                  <input type="range" min="0" max="1" step="0.01" value={track.volume} onChange={(e) => updateTrack(track.id, { volume: parseFloat(e.target.value) })} className={`absolute w-[100px] h-1.5 ${c.inputBg} rounded-full appearance-none transform -rotate-90 origin-center [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-zinc-400 [&::-webkit-slider-thumb]:rounded-sm [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-zinc-500`} style={{ left: '-10px' }} />
                  <div className="absolute right-2 top-2 bottom-2 w-2 bg-black/40 rounded-sm overflow-hidden flex flex-col justify-end border border-black/50">
                    <div id={`meter-${track.id}`} className="w-full bg-emerald-500 transition-all duration-75 ease-out" style={{ height: '0%' }}></div>
                    <div className="absolute top-0 w-full border-b border-white/40" title="0 dB"></div>
                    <div className="absolute top-[10%] w-full border-b border-white/20" title="-6 dB"></div>
                    <div className="absolute top-[20%] w-full border-b border-white/20" title="-12 dB"></div>
                    <div className="absolute top-[40%] w-full border-b border-white/10" title="-24 dB"></div>
                  </div>
                  <div className="absolute right-0 top-2 bottom-2 w-1 flex flex-col justify-between text-[5px] text-zinc-500 font-mono py-0.5" style={{ right: '-2px' }}><span>0</span><span className="mt-[6%]">-6</span><span className="mt-[6%]">-12</span><span className="mt-[20%]">-24</span></div>
                </div>
                <div className={`w-full mt-2 pt-2 border-t ${c.border} text-center`}><span className={`text-[10px] font-bold ${c.textSecondary} truncate w-full block`} title={track.name}>{track.name}</span></div>
              </div>
            ))}
            <div className={`w-24 shrink-0 ${c.bgElement} border border-red-500/30 rounded-lg flex flex-col p-2 items-center ml-auto`}>
               <div className="flex-1 w-full flex justify-center items-center relative py-4 min-h-[100px] mt-12">
                <input type="range" min="0" max="1.5" step="0.01" value={master.volume} onChange={(e) => setMaster({...master, volume: parseFloat(e.target.value)})} className={`absolute w-[100px] h-2 ${c.inputBg} rounded-full appearance-none transform -rotate-90 origin-center [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-8 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:bg-red-500 [&::-webkit-slider-thumb]:rounded-sm`} style={{ left: '-10px' }} />
                
                <div className="absolute right-2 top-2 bottom-2 w-2 bg-black/40 rounded-sm overflow-hidden flex flex-col justify-end border border-black/50">
                    <div id={`meter-master`} className="w-full bg-emerald-500 transition-all duration-75 ease-out" style={{ height: '0%' }}></div>
                    <div className="absolute top-[10%] w-full border-b border-red-500/50" title="Clip"></div>
                </div>
              </div>
              <div className={`w-full mt-2 pt-2 border-t ${c.border} text-center`}><span className="text-[10px] font-bold text-red-500">MASTER</span></div>
            </div>
          </div>
        )}

        {/* PIANO ROLL */}
        {bottomView === 'pianoroll' && (
          <div className={`h-[45%] flex-none border-t ${c.border} z-30 flex flex-col`} onClick={(e) => e.stopPropagation()}>
            <div className={`h-8 ${c.bgElement} border-b ${c.border} flex items-center px-4 justify-between`}>
              <span className={`text-xs font-bold ${c.textFaint} flex items-center gap-2`}><Piano className="w-4 h-4 text-blue-500"/> PIANO ROLL (ЛКМ - Рисовать, ПКМ - Удалить)</span>
              <button onClick={() => setBottomView(null)} className={`${c.textFaint} hover:text-blue-500`}><X className="w-4 h-4"/></button>
            </div>
            {(() => {
              const clip = clips.find(c => c.id === selectedClipId);
              if (!clip || clip.type !== 'midi') return <div className={`p-4 flex-1 flex items-center justify-center ${c.textFaint}`}>Выберите MIDI клип для редактирования</div>;
              const keys = Array.from({length: 25}, (_, i) => 72 - i); 
              const rowHeight = 24;

              const addNote = (e, pitch) => {
                e.stopPropagation();
                let start = (e.clientX - e.currentTarget.getBoundingClientRect().left) / PR_ZOOM_X;
                if (snapToGrid) start = Math.floor(start / GRID_SIZE) * GRID_SIZE;
                const note = { id: `n_${Date.now()}`, note: pitch, start, duration: 0.5 };
                setClips(prev => prev.map(c => c.id === clip.id ? { ...c, notes: [...c.notes, note] } : c));
                initAudio(); 
                const dest = trackInputGainsRef.current[clip.trackId];
                if (dest) {
                   const nodes = playInstrument(note, audioCtxRef.current.currentTime, 0.5, tracksRef.current.find(t=>t.id===clip.trackId), audioCtxRef.current, dest);
                   setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
                }
              };

              let localPlayhead = playheadTime - clip.startTime + (clip.offset || 0);

              return (
                <div className={`flex-1 flex flex-col relative overflow-hidden ${c.bgMain}`} onClick={(e) => e.stopPropagation()}>
                  <div className={`flex-none h-6 ${c.bgElement} border-b ${c.border} flex`}>
                    <div className={`w-16 border-r ${c.border} flex-none`}></div>
                    <div className="flex-1 relative cursor-text overflow-hidden" ref={prTimelineRef} onMouseDown={(e) => handleRulerMouseDown(e, true)}>
                      <div className="absolute top-0 bottom-0 left-0" style={{ width: `${clip.duration * PR_ZOOM_X}px` }}>
                        {Array.from({ length: Math.ceil(clip.duration) + 1 }).map((_, i) => (
                          <div key={i} className={`absolute h-full border-l ${c.border} flex items-center pl-1 text-[9px] ${c.textFaint} font-mono pointer-events-none`} style={{ left: `${i * PR_ZOOM_X}px` }}>{i}s</div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 flex overflow-auto relative">
                    <div className={`w-16 ${c.bgPanel} border-r ${c.border} z-20 flex flex-col sticky left-0`}>
                      {keys.map(k => {
                        const isBlack = [1, 3, 6, 8, 10].includes(k % 12);
                        const keyBg = theme === 'dark' ? (isBlack ? 'bg-zinc-900 text-zinc-500' : 'bg-zinc-200 text-zinc-800') : (isBlack ? 'bg-zinc-800 text-zinc-400' : 'bg-white text-zinc-800');
                        return (
                          <div key={k} onMouseDown={() => { 
                             initAudio(); 
                             const dest = trackInputGainsRef.current[clip.trackId];
                             if (dest) {
                                const nodes = playInstrument({note: k}, audioCtxRef.current.currentTime, 0.5, tracksRef.current.find(t=>t.id===clip.trackId), audioCtxRef.current, dest);
                                setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
                             }
                          }}
                               className={`flex-none border-b ${c.border} flex items-center justify-end px-1 text-[8px] font-bold cursor-pointer hover:brightness-110 active:brightness-90 ${keyBg}`} style={{ height: `${rowHeight}px`}}>
                            {getNoteName(k)}
                          </div>
                        );
                      })}
                    </div>
                    
                    <div className={`flex-1 relative ${c.bgMain}`} style={{ minWidth: `${clip.duration * PR_ZOOM_X}px`, height: `${keys.length * rowHeight}px`, backgroundImage: `repeating-linear-gradient(to right, transparent, transparent calc(${PR_ZOOM_X * GRID_SIZE}px - 1px), rgba(150,150,150,0.05) calc(${PR_ZOOM_X * GRID_SIZE}px - 1px), rgba(150,150,150,0.05) ${PR_ZOOM_X * GRID_SIZE}px)` }}>
                      {keys.map((k, i) => (
                        <div key={k} className={`absolute w-full border-b ${c.border} ${[1, 3, 6, 8, 10].includes(k % 12) ? 'bg-black/[0.03]' : ''}`} 
                             style={{ top: `${i * rowHeight}px`, height: `${rowHeight}px` }} onClick={(e) => addNote(e, k)}>
                        </div>
                      ))}

                      {clip.notes.map(note => {
                        const topIndex = keys.indexOf(note.note);
                        if (topIndex === -1) return null;
                        return (
                          <div key={note.id} 
                               onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setClips(prev => prev.map(c => c.id === clip.id ? { ...c, notes: c.notes.filter(n => n.id !== note.id) } : c)); }}
                               onMouseDown={(e) => { 
                                  e.stopPropagation(); setSelectedClipId(clip.id); initAudio(); 
                                  const dest = trackInputGainsRef.current[clip.trackId];
                                  if (dest) {
                                     const nodes = playInstrument(note, audioCtxRef.current.currentTime, 0.5, tracksRef.current.find(t=>t.id===clip.trackId), audioCtxRef.current, dest);
                                     setTimeout(() => { nodes.forEach(n => { try{n.disconnect()}catch(e){} }); }, 600);
                                  }
                                  setDragState({ type: 'move-note', clipId: clip.id, noteId: note.id, startX: e.clientX, startY: e.clientY, initialStart: note.start, initialNote: note.note }); 
                               }}
                               className="absolute mt-0.5 bg-blue-500 rounded border border-blue-300 shadow hover:bg-blue-400 cursor-grab active:cursor-grabbing flex items-center px-1 overflow-hidden"
                               style={{ left: `${note.start * PR_ZOOM_X}px`, top: `${topIndex * rowHeight}px`, width: `${note.duration * PR_ZOOM_X}px`, height: `${rowHeight - 2}px` }}>
                             <span className="text-[8px] text-white/90 font-bold pointer-events-none absolute left-1">{getNoteName(note.note)}</span>
                             <div className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40" onMouseDown={(e) => { e.stopPropagation(); setSelectedClipId(clip.id); setDragState({ type: 'resize-note', clipId: clip.id, noteId: note.id, startX: e.clientX, initialDuration: note.duration }); }} />
                          </div>
                        );
                      })}
                      {localPlayhead >= 0 && localPlayhead <= clip.duration && <div className="absolute top-0 bottom-0 w-px bg-emerald-500 z-30 pointer-events-none" style={{ left: `${localPlayhead * PR_ZOOM_X}px` }} />}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
