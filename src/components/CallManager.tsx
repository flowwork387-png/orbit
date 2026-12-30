import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { deleteDoc, doc, onSnapshot, setDoc, updateDoc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { sendPush } from '../lib/push';

type Call = { from: string; fromName: string; offer: string; answer: string; at: number };
const ref = (uid: string) => doc(db, 'calls', uid);

export function CallManager() {
  const [uid, setUid] = useState('');
  const [view, setView] = useState<{ name: string; state: 'incoming' | 'calling' | 'live' } | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const callId = useRef('');
  const incoming = useRef<Call | null>(null);
  const stop = useRef<() => void>(() => {});
  const timer = useRef(0);

  useEffect(() => onAuthStateChanged(auth, (u) => setUid(u?.uid || '')), []);

  const end = (remove = true) => {
    stop.current();
    stop.current = () => {};
    window.clearTimeout(timer.current);
    pc.current?.close();
    pc.current = null;
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    if (remove && callId.current) void deleteDoc(ref(callId.current)).catch(() => {});
    callId.current = '';
    incoming.current = null;
    setView(null);
  };

  const connect = async () => {
    const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.current = peer;
    mic.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    mic.current.getTracks().forEach((t) => peer.addTrack(t, mic.current!));
    peer.ontrack = (e) => {
      if (audio.current) audio.current.srcObject = e.streams[0];
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') {
        window.alert('Call could not connect on this network.');
        end();
      }
    };
    return peer;
  };

  // Wait (max 3s) so the description already contains the network candidates
  const describe = async (peer: RTCPeerConnection, d: RTCSessionDescriptionInit) => {
    await peer.setLocalDescription(d);
    await new Promise<void>((done) => {
      if (peer.iceGatheringState === 'complete') return done();
      peer.onicegatheringstatechange = () => peer.iceGatheringState === 'complete' && done();
      window.setTimeout(done, 3000);
    });
    return JSON.stringify(peer.localDescription);
  };

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(ref(uid), (snap) => {
      const c = snap.data() as Call | undefined;
      if (c && !c.answer && Date.now() - c.at < 60_000 && !callId.current) {
        callId.current = uid;
        incoming.current = c;
        setView({ name: c.fromName, state: 'incoming' });
        navigator.vibrate?.([400, 200, 400, 200, 400]);
        timer.current = window.setTimeout(() => end(), 45_000);
      } else if (!c && callId.current === uid) end(false);
    }, () => {});
  }, [uid]);

  useEffect(() => {
    const start = async (e: Event) => {
      const { to, name } = (e as CustomEvent<{ to: string; name: string }>).detail;
      if (!uid || callId.current) return;
      callId.current = to;
      setView({ name, state: 'calling' });
      try {
        const peer = await connect();
        const myName = (await getDoc(doc(db, 'users', uid))).data()?.displayName || 'Orbit user';
        const offer = await describe(peer, await peer.createOffer());
        await setDoc(ref(to), { from: uid, fromName: myName, offer, answer: '', at: Date.now() });
        void sendPush(to, myName, 'Incoming voice call').catch(() => {});
        timer.current = window.setTimeout(() => end(), 45_000);
        stop.current = onSnapshot(ref(to), (snap) => {
          const c = snap.data() as Call | undefined;
          if (!c) return end(false);
          if (c.answer && !peer.currentRemoteDescription) {
            window.clearTimeout(timer.current);
            void peer.setRemoteDescription(JSON.parse(c.answer));
            setView({ name, state: 'live' });
          }
        }, () => end(false));
      } catch {
        window.alert('Could not start the call. Allow the microphone and try again.');
        end();
      }
    };
    window.addEventListener('orbit-call', start);
    return () => window.removeEventListener('orbit-call', start);
  }, [uid]);

  const answer = async () => {
    const c = incoming.current;
    if (!c) return;
    window.clearTimeout(timer.current);
    try {
      const peer = await connect();
      await peer.setRemoteDescription(JSON.parse(c.offer));
      await updateDoc(ref(uid), { answer: await describe(peer, await peer.createAnswer()) });
      setView({ name: c.fromName, state: 'live' });
    } catch {
      window.alert('Could not answer. Allow the microphone and try again.');
      end();
    }
  };

  return (
    <>
      <audio ref={audio} autoPlay />
      {view && (
        <div className="fixed inset-0 z-[10000] flex flex-col items-center justify-center gap-4 bg-slate-950/95 text-white">
          <p className="text-2xl font-semibold">{view.name}</p>
          <p className="opacity-70">{view.state === 'incoming' ? 'Incoming voice call' : view.state === 'calling' ? 'Calling…' : 'On call'}</p>
          <div className="flex gap-4">
            {view.state === 'incoming' && <button type="button" onClick={() => void answer()} className="rounded-full bg-emerald-600 px-8 py-4 font-medium">Answer</button>}
            <button type="button" onClick={() => end()} className="rounded-full bg-red-600 px-8 py-4 font-medium">{view.state === 'incoming' ? 'Decline' : 'End'}</button>
          </div>
        </div>
      )}
    </>
  );
}
