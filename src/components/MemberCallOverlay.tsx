import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneCall, PhoneIncoming, PhoneOff, Volume2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { MemberAudioCallSession, MemberInboxPartner } from '../types';
import { getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

type CallPhase = 'idle' | 'outgoing_ringing' | 'incoming_ringing' | 'connecting' | 'active';

function formatCallDurationBn(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return toBnDigits(`${mm}:${ss}`);
}

export function MemberCallOverlay() {
  const { currentMemberAuth, isCloudSynced, getMemberAuthHeaders, showToast } = useStore();

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [callSession, setCallSession] = useState<MemberAudioCallSession | null>(null);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [busyAction, setBusyAction] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const addedCandidateKeysRef = useRef<Set<string>>(new Set());
  const pendingIceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const callSessionRef = useRef<MemberAudioCallSession | null>(null);
  const phaseRef = useRef<CallPhase>('idle');
  const ringIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    callSessionRef.current = callSession;
  }, [callSession]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const stopRingtone = useCallback(() => {
    if (ringIntervalRef.current) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
  }, []);

  const startRingtone = useCallback(
    (incoming: boolean) => {
      stopRingtone();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const playTone = () => {
        try {
          const ctx = audioCtxRef.current || new AudioCtx();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(incoming ? 523.25 : 440, ctx.currentTime);
          if (incoming) {
            osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.18);
          }
          gain.gain.setValueAtTime(0.001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.45);
        } catch {
          // autoplay policy may block sound before interaction
        }
      };

      playTone();
      ringIntervalRef.current = window.setInterval(playTone, incoming ? 1600 : 2300);
    },
    [stopRingtone],
  );

  const cleanupPeer = useCallback(() => {
    stopRingtone();
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    addedCandidateKeysRef.current.clear();
    pendingIceQueueRef.current = [];
    setMuted(false);
    setDurationSec(0);
    setPhase('idle');
    setCallSession(null);
  }, [stopRingtone]);

  useEffect(() => {
    if (!currentMemberAuth) {
      cleanupPeer();
    }
  }, [currentMemberAuth, cleanupPeer]);

  // Call duration timer while active
  useEffect(() => {
    if (phase !== 'active') {
      setDurationSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    while (pendingIceQueueRef.current.length > 0) {
      const cand = pendingIceQueueRef.current.shift()!;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore invalid/stale candidate
      }
    }
  }, []);

  const ingestRemoteCandidates = useCallback(
    async (candidates: string[]) => {
      const pc = pcRef.current;
      if (!pc || !Array.isArray(candidates)) return;
      for (const raw of candidates) {
        if (addedCandidateKeysRef.current.has(raw)) continue;
        addedCandidateKeysRef.current.add(raw);
        try {
          const parsed = JSON.parse(raw) as RTCIceCandidateInit;
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(parsed));
          } else {
            pendingIceQueueRef.current.push(parsed);
          }
        } catch {
          // ignore malformed candidate
        }
      }
    },
    [],
  );

  const sendIceCandidateToServer = useCallback(
    async (callId: string, candidate: RTCIceCandidate) => {
      if (!callId || !isCloudSynced) return;
      try {
        await fetch(`/api/member-calls/${encodeURIComponent(callId)}/candidate`, {
          method: 'POST',
          headers: getMemberAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({ candidate: JSON.stringify(candidate.toJSON()) }),
        });
      } catch {
        // ignore transient network failure
      }
    },
    [isCloudSynced, getMemberAuthHeaders],
  );

  const endOrRejectCall = useCallback(
    async (action: 'end' | 'reject' = 'end', notifyMessage?: string) => {
      const active = callSessionRef.current;
      cleanupPeer();
      if (notifyMessage) {
        showToast(notifyMessage, 'info');
      }
      if (active?.id && isCloudSynced) {
        try {
          await fetch(`/api/member-calls/${encodeURIComponent(active.id)}/end`, {
            method: 'POST',
            headers: getMemberAuthHeaders(),
            credentials: 'include',
            body: JSON.stringify({ action }),
          });
        } catch {
          // ignore
        }
      }
    },
    [cleanupPeer, isCloudSynced, getMemberAuthHeaders, showToast],
  );

  const createConfiguredPeer = useCallback(
    (stream: MediaStream, getCallId: () => string) => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
      pc.ontrack = (event) => {
        const audioEl = remoteAudioRef.current;
        if (!audioEl) return;
        const remoteStream = event.streams[0] || new MediaStream([event.track]);
        audioEl.srcObject = remoteStream;
        void audioEl.play().catch(() => undefined);
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const cid = getCallId();
          if (cid) {
            void sendIceCandidateToServer(cid, event.candidate);
          }
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          stopRingtone();
          setPhase('active');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          if (phaseRef.current === 'active' || phaseRef.current === 'connecting') {
            void endOrRejectCall('end', 'অডিও কল সংযোগ বিচ্ছিন্ন হয়েছে');
          }
        }
      };
      pcRef.current = pc;
      return pc;
    },
    [sendIceCandidateToServer, stopRingtone, endOrRejectCall],
  );

  // Caller initiates audio call
  const startOutgoingCall = useCallback(
    async (partner: MemberInboxPartner) => {
      if (!currentMemberAuth || !isCloudSynced) {
        showToast('অডিও কল করার জন্য লগইন ও ক্লাউড সংযোগ প্রয়োজন', 'error');
        return;
      }
      if (phaseRef.current !== 'idle') {
        showToast('ইতিমধ্যেই একটি কল চলছে', 'info');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        showToast('আপনার ব্রাউজার অডিও কল সমর্থন করছে না', 'error');
        return;
      }

      setBusyAction(true);
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        } catch {
          showToast('অডিও কল করার জন্য মাইক্রোফোনের অনুমতি (Allow Microphone) দিন', 'error');
          return;
        }
        localStreamRef.current = stream;

        let activeCallId = '';
        const pendingLocalCandidates: RTCIceCandidate[] = [];
        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
        pc.ontrack = (event) => {
          const audioEl = remoteAudioRef.current;
          if (!audioEl) return;
          audioEl.srcObject = event.streams[0] || new MediaStream([event.track]);
          void audioEl.play().catch(() => undefined);
        };
        pc.onicecandidate = (event) => {
          if (!event.candidate) return;
          if (activeCallId) {
            void sendIceCandidateToServer(activeCallId, event.candidate);
          } else {
            pendingLocalCandidates.push(event.candidate);
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            stopRingtone();
            setPhase('active');
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            if (phaseRef.current === 'active' || phaseRef.current === 'connecting') {
              void endOrRejectCall('end', 'অডিও কল সংযোগ বিচ্ছিন্ন হয়েছে');
            }
          }
        };
        pcRef.current = pc;

        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);

        const res = await fetch('/api/member-calls/start', {
          method: 'POST',
          headers: getMemberAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            toMemberId: partner.id,
            offerSdp: offer.sdp,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          call?: MemberAudioCallSession;
          error?: string;
        };
        if (!res.ok || !body.ok || !body.call) {
          cleanupPeer();
          showToast(body.error || 'অডিও কল শুরু করা যায়নি', 'error');
          return;
        }

        activeCallId = body.call.id;
        setCallSession(body.call);
        setPhase('outgoing_ringing');
        startRingtone(false);

        for (const cand of pendingLocalCandidates) {
          void sendIceCandidateToServer(activeCallId, cand);
        }
      } finally {
        setBusyAction(false);
      }
    },
    [
      currentMemberAuth,
      isCloudSynced,
      getMemberAuthHeaders,
      showToast,
      sendIceCandidateToServer,
      stopRingtone,
      endOrRejectCall,
      cleanupPeer,
      startRingtone,
    ],
  );

  // Callee answers incoming call
  const acceptIncomingCall = useCallback(async () => {
    const incoming = callSessionRef.current;
    if (!incoming || !incoming.offerSdp || busyAction) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      showToast('আপনার ব্রাউজার অডিও কল সমর্থন করছে না', 'error');
      return;
    }

    setBusyAction(true);
    stopRingtone();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        showToast('কল ধরতে মাইক্রোফোনের অনুমতি দিন', 'error');
        return;
      }
      localStreamRef.current = stream;

      const pc = createConfiguredPeer(stream, () => incoming.id);
      await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: incoming.offerSdp }));
      await ingestRemoteCandidates(incoming.callerCandidates || []);
      await flushPendingIce(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const res = await fetch(`/api/member-calls/${encodeURIComponent(incoming.id)}/answer`, {
        method: 'POST',
        headers: getMemberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ answerSdp: answer.sdp }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        call?: MemberAudioCallSession;
        error?: string;
      };
      if (!res.ok || !body.ok || !body.call) {
        cleanupPeer();
        showToast(body.error || 'কলটি আর সক্রিয় নেই', 'info');
        return;
      }

      setCallSession(body.call);
      setPhase('connecting');
      await ingestRemoteCandidates(body.call.callerCandidates || []);
    } finally {
      setBusyAction(false);
    }
  }, [
    busyAction,
    stopRingtone,
    showToast,
    createConfiguredPeer,
    ingestRemoteCandidates,
    flushPendingIce,
    getMemberAuthHeaders,
    cleanupPeer,
  ]);

  // Handle server call state updates (from WS or Poll)
  const reconcileServerCall = useCallback(
    async (serverCall: MemberAudioCallSession) => {
      const current = callSessionRef.current;
      const myId = currentMemberAuth?.id;
      if (!myId) return;

      if (serverCall.status === 'ended' || serverCall.status === 'rejected') {
        if (current?.id === serverCall.id) {
          const msg =
            serverCall.status === 'rejected'
              ? 'কলটি রিসিভ করা হয়নি (কেটে দেওয়া হয়েছে)'
              : serverCall.endedReason === 'timeout'
                ? 'কোনো সাড়া পাওয়া যায়নি'
                : 'অডিও কল শেষ হয়েছে';
          cleanupPeer();
          showToast(msg, 'info');
        }
        return;
      }

      // Incoming call for me when idle
      if (
        serverCall.calleeId === myId &&
        serverCall.status === 'ringing' &&
        phaseRef.current === 'idle'
      ) {
        setCallSession(serverCall);
        setPhase('incoming_ringing');
        startRingtone(true);
        return;
      }

      if (!current || current.id !== serverCall.id) return;

      // Caller received callee's answer
      if (
        serverCall.callerId === myId &&
        serverCall.status === 'active' &&
        serverCall.answerSdp &&
        pcRef.current &&
        !pcRef.current.remoteDescription
      ) {
        stopRingtone();
        setCallSession(serverCall);
        setPhase('connecting');
        try {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: serverCall.answerSdp }),
          );
          await flushPendingIce(pcRef.current);
        } catch {
          // ignore
        }
      }

      const remoteCands =
        serverCall.callerId === myId
          ? serverCall.calleeCandidates || []
          : serverCall.callerCandidates || [];
      await ingestRemoteCandidates(remoteCands);
    },
    [
      currentMemberAuth?.id,
      cleanupPeer,
      showToast,
      startRingtone,
      stopRingtone,
      flushPendingIce,
      ingestRemoteCandidates,
    ],
  );

  // Listen for Start Call trigger from Inbox
  useEffect(() => {
    const onStartCall = (evt: Event) => {
      const detail = (evt as CustomEvent<{ partner?: MemberInboxPartner }>).detail;
      if (detail?.partner) {
        void startOutgoingCall(detail.partner);
      }
    };
    window.addEventListener('cksb:start-member-call', onStartCall);
    return () => window.removeEventListener('cksb:start-member-call', onStartCall);
  }, [startOutgoingCall]);

  // Listen for real-time WebSocket signaling events
  useEffect(() => {
    if (!currentMemberAuth) return;
    const onWs = (evt: Event) => {
      const msg = (evt as CustomEvent<{ event?: string; payload?: any }>).detail;
      if (!msg?.event) return;
      if (
        msg.event === 'call:incoming' ||
        msg.event === 'call:answered' ||
        msg.event === 'call:ended'
      ) {
        if (msg.payload?.call) {
          void reconcileServerCall(msg.payload.call as MemberAudioCallSession);
        }
      } else if (msg.event === 'call:candidate') {
        const cur = callSessionRef.current;
        if (cur && msg.payload?.callId === cur.id && typeof msg.payload?.candidate === 'string') {
          void ingestRemoteCandidates([msg.payload.candidate]);
        }
      }
    };
    window.addEventListener('cksb:member-ws', onWs);
    return () => window.removeEventListener('cksb:member-ws', onWs);
  }, [currentMemberAuth, reconcileServerCall, ingestRemoteCandidates]);

  // HTTP signaling poll fallback (works seamlessly on Vercel Serverless too)
  useEffect(() => {
    if (!currentMemberAuth || !isCloudSynced) return;
    let active = true;

    const poll = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      try {
        const trackedId = callSessionRef.current?.id;
        const qs = trackedId ? `?callId=${encodeURIComponent(trackedId)}` : '';
        const res = await fetch(`/api/member-calls/poll${qs}`, {
          headers: getMemberAuthHeaders(),
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          incomingCall?: MemberAudioCallSession | null;
          trackedCall?: MemberAudioCallSession | null;
        } | null;
        if (!body || !active) return;
        if (body.trackedCall) {
          await reconcileServerCall(body.trackedCall);
        }
        if (body.incomingCall && phaseRef.current === 'idle') {
          await reconcileServerCall(body.incomingCall);
        }
      } catch {
        // ignore transient polling failure
      }
    };

    const intervalMs = phase === 'idle' ? 4000 : 1200;
    void poll();
    const timer = window.setInterval(() => void poll(), intervalMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [currentMemberAuth, isCloudSynced, phase, getMemberAuthHeaders, reconcileServerCall]);

  // End call cleanly on page unload
  useEffect(() => {
    const onUnload = () => {
      if (callSessionRef.current?.id) {
        cleanupPeer();
      }
    };
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, [cleanupPeer]);

  const toggleMute = () => {
    if (!localStreamRef.current) return;
    const nextMuted = !muted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setMuted(nextMuted);
  };

  if (!currentMemberAuth) return null;

  const isCaller = callSession?.callerId === currentMemberAuth.id;
  const peerName = callSession ? (isCaller ? callSession.calleeName : callSession.callerName) : '';
  const peerMemberNo = callSession
    ? isCaller
      ? callSession.calleeMemberNo
      : callSession.callerMemberNo
    : '';
  const peerPhoto = callSession
    ? isCaller
      ? callSession.calleePhotoUrl
      : callSession.callerPhotoUrl
    : undefined;

  return (
    <>
      {/* Hidden audio output element for live WebRTC voice stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {phase !== 'idle' && callSession ? (
        <div
          role="dialog"
          aria-label="অডিও কল"
          className="fixed bottom-20 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] max-w-xs rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-2xl p-4 space-y-4 no-print"
        >
          <div className="flex items-center gap-3">
            {peerPhoto ? (
              <ResilientImage
                src={peerPhoto}
                alt={peerName}
                className="w-12 h-12 rounded-full object-cover border-2 border-emerald-400 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-blue-600 text-white font-bold text-sm flex items-center justify-center border-2 border-blue-400 shrink-0">
                {getInitials(peerName)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate">{peerName}</p>
              <p className="text-[11px] text-slate-300 tabular-nums truncate">
                সদস্য নং: {peerMemberNo}
              </p>
              <p className="text-xs font-semibold mt-0.5 flex items-center gap-1.5 text-emerald-300">
                {phase === 'incoming_ringing' ? (
                  <>
                    <PhoneIncoming className="w-3.5 h-3.5 animate-pulse" />
                    <span>ইনকামিং অডিও কল আসছে...</span>
                  </>
                ) : phase === 'outgoing_ringing' ? (
                  <>
                    <PhoneCall className="w-3.5 h-3.5 animate-pulse" />
                    <span>রিং হচ্ছে...</span>
                  </>
                ) : phase === 'connecting' ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 animate-pulse" />
                    <span>কল সংযুক্ত হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Phone className="w-3.5 h-3.5" />
                    <span className="tabular-nums">চলমান কল · {formatCallDurationBn(durationSec)}</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {phase === 'incoming_ringing' ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void endOrRejectCall('reject')}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <PhoneOff className="w-4 h-4" />
                <span>কেটে দিন</span>
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void acceptIncomingCall()}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <Phone className="w-4 h-4" />
                <span>কল ধরুন</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={toggleMute}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer ${
                  muted
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                }`}
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{muted ? 'আনমিউট' : 'মিউট'}</span>
              </button>
              <button
                type="button"
                onClick={() => void endOrRejectCall('end')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold text-white cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>কল শেষ</span>
              </button>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
