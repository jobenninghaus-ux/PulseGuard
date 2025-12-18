
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { HeartRateData, UserSettings, ECGRecording, AlarmSoundType } from './types';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import Settings from './components/Settings';
import ECGRecordingModule from './components/ECGRecordingModule';
import ECGHistory from './components/ECGHistory';

const DEFAULT_SETTINGS: UserSettings = {
  maxHeartRateThreshold: 100,
  alarmEnabled: true,
  fitbitConnected: false,
  useMockData: true,
  alarmSound: 'system',
};

const App: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(() => {
    const saved = localStorage.getItem('pulseguard_settings');
    return saved ? JSON.parse(saved) : DEFAULT_SETTINGS;
  });
  
  const [heartRateHistory, setHeartRateHistory] = useState<HeartRateData[]>([]);
  const [currentPulse, setCurrentPulse] = useState<number>(72);
  const [isAlarmTriggered, setIsAlarmTriggered] = useState(false);
  const [recordings, setRecordings] = useState<ECGRecording[]>(() => {
    const saved = localStorage.getItem('pulseguard_recordings');
    return saved ? JSON.parse(saved) : [];
  });
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const lastNotificationTime = useRef<number>(0);

  // Persistence
  useEffect(() => {
    localStorage.setItem('pulseguard_settings', JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    localStorage.setItem('pulseguard_recordings', JSON.stringify(recordings));
  }, [recordings]);

  // Request Notification Permission
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  const triggerNotification = useCallback((pulse: number) => {
    const now = Date.now();
    // Throttle notifications to every 30 seconds to avoid spamming
    if (now - lastNotificationTime.current < 30000) return;

    if (Notification.permission === 'granted' && document.visibilityState === 'hidden') {
      const isSystemSound = settings.alarmSound === 'system';
      
      new Notification('PulseGuard Warnung!', {
        body: `Kritischer Puls erkannt: ${pulse} BPM. Bitte überprüfen Sie Ihren Zustand.`,
        tag: 'pulse-alert',
        // silent: false tells the OS to play its default notification sound
        // silent: true means we handle the sound manually via Web Audio API
        silent: !isSystemSound, 
        badge: '/favicon.ico',
        icon: '/favicon.ico'
      });
      lastNotificationTime.current = now;
    }
  }, [settings.alarmSound]);

  const playAlarm = useCallback(() => {
    if (!settings.alarmEnabled) return;
    
    // We only play manual sounds if not set to 'system' 
    // (System sounds are handled by the Notification API itself)
    if (settings.alarmSound === 'system') return;

    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    switch (settings.alarmSound) {
      case 'classic':
        osc.type = 'square';
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        break;
      case 'siren':
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(400, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.5);
        break;
      case 'pulse':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(100, ctx.currentTime);
        gain.gain.setValueAtTime(0.8, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
        break;
      default: // digital
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
    }
    
    gain.gain.setValueAtTime(0.4, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  }, [settings.alarmEnabled, settings.alarmSound]);

  useEffect(() => {
    const interval = setInterval(() => {
      let nextPulse: number;
      if (settings.useMockData) {
        const change = Math.floor(Math.random() * 5) - 2;
        nextPulse = Math.max(60, Math.min(180, currentPulse + change));
        if (Math.random() > 0.98) nextPulse += 30; // Random spike for testing background alert
      } else {
        nextPulse = currentPulse; 
      }

      setCurrentPulse(nextPulse);
      
      const newData: HeartRateData = {
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        value: nextPulse
      };

      setHeartRateHistory(prev => [...prev.slice(-29), newData]);

      if (nextPulse > settings.maxHeartRateThreshold) {
        setIsAlarmTriggered(true);
        playAlarm();
        triggerNotification(nextPulse);
      } else {
        setIsAlarmTriggered(false);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [currentPulse, settings.maxHeartRateThreshold, settings.useMockData, playAlarm, triggerNotification]);

  const saveRecording = (newRecording: ECGRecording) => {
    setRecordings(prev => [newRecording, ...prev]);
  };

  const deleteRecording = (id: string) => {
    setRecordings(prev => prev.filter(r => r.id !== id));
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      
      <main className="flex-1 container mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          <Dashboard 
            currentPulse={currentPulse} 
            history={heartRateHistory} 
            threshold={settings.maxHeartRateThreshold}
            isAlarmTriggered={isAlarmTriggered}
          />
          
          <ECGRecordingModule onSave={saveRecording} currentPulse={currentPulse} />
          
          <ECGHistory recordings={recordings} onDelete={deleteRecording} />
        </div>

        <div className="space-y-8">
          <Settings settings={settings} onUpdate={setSettings} onTestSound={playAlarm} />
          
          <div className="bg-slate-800/50 p-6 rounded-3xl border border-slate-700">
            <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-4">Überwachung aktiv</h3>
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 bg-slate-900/50 rounded-2xl border border-indigo-500/30">
                <div className="p-2 bg-indigo-500/10 rounded-lg">
                  <svg className="w-5 h-5 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-100 mb-1">Hintergrund-Modus</h4>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Die App überwacht Ihren Puls auch, wenn das Handy gesperrt ist. 
                    <strong className="text-slate-200 block mt-1">Tipp: Installieren Sie die App ("Zum Startbildschirm hinzufügen"), um die Stabilität im Hintergrund zu maximieren.</strong>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="py-6 text-center text-slate-500 text-sm border-t border-slate-800">
        © 2024 PulseGuard Safety Systems. Pulsüberwachung 24/7 aktiv.
      </footer>
    </div>
  );
};

export default App;
