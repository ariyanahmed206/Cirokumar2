import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { MemberAudioCallSession, MemberInboxPartner } from '../types';
import { getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:openrelay.metered.ca:80' },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

type CallPhase = 'idle' | 'outgoing_ringing' | 'incoming_ringing' | 'connecting' | 'active';

function formatCallDurationBn(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return toBnDigits(`${mm}:${ss}`);
}

/**
 * Multi-stage resilient microphone requester designed to work around Android
 * Chat Head / Floating Bubble overlay touch-filtering and strict constraint rejections.
 */
async function requestMicrophoneResilient(): Promise<{
  stream: MediaStream | null;
  errorName?: string;
}> {
  try {
    if (typeof window !== 'undefined' && typeof window.focus === 'function') {
      window.focus();
    }
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  } catch {
    // ignore focus errors
  }

  let lastErrorName = '';
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      return { stream };
    } catch (err) {
      lastErrorName = err instanceof DOMException ? err.name : 'Error';
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      return { stream };
    } catch (err) {
      lastErrorName = err instanceof DOMException ? err.name : lastErrorName || 'NotAllowedError';
    }
  }

  const navAny = navigator as unknown as {
    webkitGetUserMedia?: (
      constraints: MediaStreamConstraints,
      success: (s: MediaStream) => void,
      error: (e: unknown) => void,
    ) => void;
    mozGetUserMedia?: (
      constraints: MediaStreamConstraints,
      success: (s: MediaStream) => void,
      error: (e: unknown) => void,
    ) => void;
  };
  const legacyGetUserMedia = navAny?.webkitGetUserMedia || navAny?.mozGetUserMedia;
  if (typeof legacyGetUserMedia === 'function') {
    try {
      const stream = await new Promise<MediaStream>((resolve, reject) => {
        legacyGetUserMedia.call(navigator, { audio: true, video: false }, resolve, reject);
      });
      return { stream };
    } catch (err) {
      lastErrorName = err instanceof DOMException ? err.name : lastErrorName || 'NotAllowedError';
    }
  }

  return { stream: null, errorName: lastErrorName || 'NotAllowedError' };
}

export function MemberCallOverlay() {
  const { currentMemberAuth, isCloudSynced, getMemberAuthHeaders, showToast } = useStore();

  const [phase, setPhase] = useState<CallPhase>('idle');
  const [callSession, setCallSession] = useState<MemberAudioCallSession | null>(null);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [localOnHold, setLocalOnHold] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [busyAction, setBusyAction] = useState(false);
  const [micBlockedReason, setMicBlockedReason] = useState<string | null>(null);
  const [micRetrying, setMicRetrying] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const audioTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const addedCandidateKeysRef = useRef<Set<string>>(new Set());
  const pendingIceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const candidateSendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const disconnectTimerRef = useRef<number | null>(null);
  const callSessionRef = useRef<MemberAudioCallSession | null>(null);
  const phaseRef = useRef<CallPhase>('idle');
  const durationSecRef = useRef(0);
  const ringIntervalRef = useRef<number | null>(null);
  const ringAudioCtxRef = useRef<AudioContext | null>(null);
  const boostCtxRef = useRef<AudioContext | null>(null);
  const boostGainRef = useRef<GainNode | null>(null);
  const mutedRef = useRef(false);
  const localOnHoldRef = useRef(false);
  const isEitherHoldRef = useRef(false);

  useEffect(() => {
    callSessionRef.current = callSession;
  }, [callSession]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    localOnHoldRef.current = localOnHold;
  }, [localOnHold]);

  const teardownLoudspeakerBoost = useCallback(() => {
    if (boostCtxRef.current) {
      try {
        void boostCtxRef.current.close();
      } catch {
        // ignore
      }
      boostCtxRef.current = null;
      boostGainRef.current = null;
    }
  }, []);

  const stopRingtone = useCallback(() => {
    if (ringIntervalRef.current) {
      window.clearInterval(ringIntervalRef.current);
      ringIntervalRef.current = null;
    }
    if (ringAudioCtxRef.current) {
      try {
        void ringAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      ringAudioCtxRef.current = null;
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
          const ctx = ringAudioCtxRef.current || new AudioCtx();
          ringAudioCtxRef.current = ctx;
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

  const clearDisconnectTimer = useCallback(() => {
    if (disconnectTimerRef.current) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
  }, []);

  const attemptPlayRemoteAudio = useCallback(async () => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = isEitherHoldRef.current;
    if (!boostCtxRef.current || boostCtxRef.current.state !== 'running') {
      audioEl.volume = 1;
    }
    try {
      await audioEl.play();
      setAudioPlaybackBlocked(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setAudioPlaybackBlocked(true);
      }
    }
  }, []);

  const unlockRemoteAudioGesture = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    try {
      audioEl.muted = false;
      audioEl.volume = 1;
      const p = audioEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => setAudioPlaybackBlocked(false)).catch(() => undefined);
      }
    } catch {
      // ignore unlock error prior to stream attachment
    }
  }, []);

  const cleanupPeer = useCallback(() => {
    clearDisconnectTimer();
    stopRingtone();
    teardownLoudspeakerBoost();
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
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = 1;
    }
    addedCandidateKeysRef.current.clear();
    pendingIceQueueRef.current = [];
    candidateSendQueueRef.current = Promise.resolve();
    audioTransceiverRef.current = null;
    durationSecRef.current = 0;
    setAudioPlaybackBlocked(false);
    setMicBlockedReason(null);
    setMicRetrying(false);
    setMuted(false);
    setSpeakerOn(false);
    setLocalOnHold(false);
    setMinimized(false);
    setDurationSec(0);
    setPhase('idle');
    setCallSession(null);
  }, [clearDisconnectTimer, stopRingtone, teardownLoudspeakerBoost]);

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

  // Apply hold & speaker mute state cleanly to tracks & remote audio element
  const isCaller = Boolean(
    currentMemberAuth && callSession && callSession.callerId === currentMemberAuth.id,
  );
  const peerOnHold = Boolean(
    callSession && (isCaller ? callSession.calleeOnHold : callSession.callerOnHold),
  );
  const isEitherHold = localOnHold || peerOnHold;

  useEffect(() => {
    isEitherHoldRef.current = isEitherHold;
    if (localStreamRef.current) {
      const shouldTransmit = !muted && !localOnHold;
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = shouldTransmit;
      }
    }
    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      audioEl.muted = isEitherHold;
      if (!isEitherHold && (!boostCtxRef.current || boostCtxRef.current.state !== 'running')) {
        audioEl.volume = 1;
      }
    }
  }, [muted, localOnHold, isEitherHold]);

  // Fetch optional private TURN server credentials from server when logged in
  useEffect(() => {
    if (!currentMemberAuth || !isCloudSynced) return;
    let cancelled = false;
    void fetch('/api/member-calls/ice-servers', {
      headers: getMemberAuthHeaders(),
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { hasCustomTurn?: boolean; iceServers?: RTCIceServer[] } | null) => {
        if (cancelled || !body?.iceServers || !Array.isArray(body.iceServers)) return;
        if (body.hasCustomTurn) {
          iceServersRef.current = body.iceServers;
        } else {
          iceServersRef.current = DEFAULT_ICE_SERVERS;
        }
      })
      .catch(() => {
        iceServersRef.current = DEFAULT_ICE_SERVERS;
      });
    return () => {
      cancelled = true;
    };
  }, [currentMemberAuth, isCloudSynced, getMemberAuthHeaders]);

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

  const ingestRemoteCandidates = useCallback(async (candidates: string[]) => {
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
  }, []);

  const sendIceCandidateToServer = useCallback(
    (callId: string, candidate: RTCIceCandidate) => {
      if (!callId || !isCloudSynced) return;
      const serialized = JSON.stringify(candidate.toJSON());
      candidateSendQueueRef.current = candidateSendQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          if (!callSessionRef.current || callSessionRef.current.id !== callId) {
            // Still allow sending during initial call setup before setCallSession resolves
            if (phaseRef.current === 'idle') return;
          }
          try {
            await fetch(`/api/member-calls/${encodeURIComponent(callId)}/candidate`, {
              method: 'POST',
              headers: getMemberAuthHeaders(),
              credentials: 'include',
              body: JSON.stringify({ candidate: serialized }),
            });
          } catch {
            // ignore transient network failure
          }
        });
    },
    [isCloudSynced, getMemberAuthHeaders],
  );

  const endOrRejectCall = useCallback(
    async (
      action: 'end' | 'reject' = 'end',
      notifyMessage?: string,
      reason?: string,
    ) => {
      const active = callSessionRef.current;
      const finalDurationSec =
        phaseRef.current === 'active' ? durationSecRef.current : 0;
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
            body: JSON.stringify({
              action,
              ...(reason ? { reason } : {}),
              ...(finalDurationSec > 0 ? { durationSec: finalDurationSec } : {}),
            }),
          });
        } catch {
          // ignore
        } finally {
          window.dispatchEvent(new CustomEvent('cksb:dm-refresh-request'));
        }
      }
    },
    [cleanupPeer, isCloudSynced, getMemberAuthHeaders, showToast],
  );

  // Outgoing call ring timeout after 45s -> log missed call automatically
  useEffect(() => {
    if (phase !== 'outgoing_ringing') return;
    const timer = window.setTimeout(() => {
      if (phaseRef.current === 'outgoing_ringing') {
        void endOrRejectCall(
          'end',
          'কোনো সাড়া পাওয়া যায়নি — মিস কল হয়েছে',
          'timeout',
        );
      }
    }, 45_000);
    return () => window.clearTimeout(timer);
  }, [phase, endOrRejectCall]);

  const attachPeerHandlers = useCallback(
    (pc: RTCPeerConnection, getCallId: () => string, pendingLocalCands?: RTCIceCandidate[]) => {
      pc.ontrack = (event) => {
        const audioEl = remoteAudioRef.current;
        if (!audioEl) return;
        const remoteStream = event.streams[0] || new MediaStream([event.track]);
        audioEl.srcObject = remoteStream;
        audioEl.muted = isEitherHoldRef.current;
        audioEl.volume = 1;
        stopRingtone();
        void attemptPlayRemoteAudio();
      };
      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const cid = getCallId();
        if (cid) {
          sendIceCandidateToServer(cid, event.candidate);
        } else if (pendingLocalCands) {
          pendingLocalCands.push(event.candidate);
        }
      };
      const markConnected = () => {
        clearDisconnectTimer();
        stopRingtone();
        setPhase('active');
        void attemptPlayRemoteAudio();
      };
      const scheduleDisconnectEnd = () => {
        if (phaseRef.current !== 'active' && phaseRef.current !== 'connecting') return;
        if (disconnectTimerRef.current) return;
        disconnectTimerRef.current = window.setTimeout(() => {
          disconnectTimerRef.current = null;
          const st = pc.connectionState;
          const ist = pc.iceConnectionState;
          if (
            (st === 'disconnected' || st === 'failed' || ist === 'disconnected' || ist === 'failed') &&
            (phaseRef.current === 'active' || phaseRef.current === 'connecting')
          ) {
            void endOrRejectCall('end', 'অডিও কল সংযোগ বিচ্ছিন্ন হয়েছে');
          }
        }, 5500);
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          markConnected();
        } else if (pc.connectionState === 'failed') {
          if (phaseRef.current === 'active' || phaseRef.current === 'connecting') {
            clearDisconnectTimer();
            void endOrRejectCall('end', 'অডিও কল সংযোগ বিচ্ছিন্ন হয়েছে');
          }
        } else if (pc.connectionState === 'disconnected') {
          scheduleDisconnectEnd();
        }
      };
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          markConnected();
        } else if (pc.iceConnectionState === 'failed') {
          if (phaseRef.current === 'active' || phaseRef.current === 'connecting') {
            clearDisconnectTimer();
            void endOrRejectCall('end', 'অডিও কল সংযোগ বিচ্ছিন্ন হয়েছে');
          }
        } else if (pc.iceConnectionState === 'disconnected') {
          scheduleDisconnectEnd();
        }
      };
    },
    [
      attemptPlayRemoteAudio,
      clearDisconnectTimer,
      endOrRejectCall,
      sendIceCandidateToServer,
      stopRingtone,
    ],
  );

  // Mid-call microphone enable/retry without interrupting an active call
  const retryMicrophoneInCall = useCallback(async () => {
    if (micRetrying) return;
    setMicRetrying(true);
    try {
      const { stream } = await requestMicrophoneResilient();
      if (!stream) {
        setMicBlockedReason(
          'চ্যাট হেড বা ফ্লোটিং বাবল স্ক্রিনের ওপর থাকলে অ্যান্ড্রয়েড Allow বাটন আটকে দেয় — বাবলটি পাশে সরিয়ে আবার নিচের বাটনে ট্যাপ করুন।',
        );
        showToast('ফ্লোটিং বাবল/চ্যাট হেড সরিয়ে আবার “মাইক্রোফোন চালু করুন” চাপুন', 'info');
        return;
      }

      if (localStreamRef.current) {
        for (const oldTrack of localStreamRef.current.getTracks()) {
          try {
            oldTrack.stop();
          } catch {
            // ignore
          }
        }
      }
      localStreamRef.current = stream;
      const shouldTransmit = !mutedRef.current && !localOnHoldRef.current;
      for (const track of stream.getAudioTracks()) {
        track.enabled = shouldTransmit;
      }
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack && audioTransceiverRef.current) {
        await audioTransceiverRef.current.sender.replaceTrack(audioTrack);
      } else if (audioTrack && pcRef.current) {
        pcRef.current.addTrack(audioTrack, stream);
      }
      setMicBlockedReason(null);
      window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
      showToast('মাইক্রোফোন চালু হয়েছে!');
    } catch {
      showToast('মাইক্রোফোন চালু করা যায়নি — আবার চেষ্টা করুন', 'error');
    } finally {
      setMicRetrying(false);
    }
  }, [micRetrying, showToast]);

  // Caller initiates audio call (continues seamlessly even if overlay blocks mic prompt initially)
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
      if (typeof RTCPeerConnection === 'undefined') {
        showToast('আপনার ব্রাউজার অডিও কল সমর্থন করছে না', 'error');
        return;
      }

      setBusyAction(true);
      setMinimized(false);
      setMicBlockedReason(null);
      setAudioPlaybackBlocked(false);
      unlockRemoteAudioGesture();
      try {
        const { stream } = await requestMicrophoneResilient();
        localStreamRef.current = stream;
        if (stream) {
          window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
        } else {
          setMicBlockedReason(
            'চ্যাট হেড বা ফ্লোটিং বাবলের কারণে মাইক্রোফোন অনুমতি আটকে আছে — আপনি কথা শুনতে পাবেন, নিচের বাটন দিয়ে মাইক্রোফোন চালু করুন।',
          );
          showToast(
            'মাইক্রোফোন অনুমতি আটকে আছে — শুনতে পাচ্ছেন, নিচ থেকে মাইক্রোফোন চালু করুন',
            'info',
          );
        }

        let activeCallId = '';
        const pendingLocalCandidates: RTCIceCandidate[] = [];
        const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
        const audioTrack = stream?.getAudioTracks()[0] || null;
        if (stream && audioTrack) {
          const sender = pc.addTrack(audioTrack, stream);
          const matchingTransceiver =
            pc.getTransceivers?.().find((t) => t.sender === sender) || null;
          if (matchingTransceiver) {
            matchingTransceiver.direction = 'sendrecv';
            audioTransceiverRef.current = matchingTransceiver;
          }
        } else if (typeof pc.addTransceiver === 'function') {
          const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
          audioTransceiverRef.current = transceiver;
        }
        attachPeerHandlers(pc, () => activeCallId, pendingLocalCandidates);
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
          sendIceCandidateToServer(activeCallId, cand);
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
      unlockRemoteAudioGesture,
      attachPeerHandlers,
      sendIceCandidateToServer,
      cleanupPeer,
      startRingtone,
    ],
  );

  // Callee answers incoming call (continues seamlessly even if overlay blocks mic prompt initially)
  const acceptIncomingCall = useCallback(async () => {
    const incoming = callSessionRef.current;
    if (!incoming || !incoming.offerSdp || busyAction) return;
    if (typeof RTCPeerConnection === 'undefined') {
      showToast('আপনার ব্রাউজার অডিও কল সমর্থন করছে না', 'error');
      return;
    }

    setBusyAction(true);
    setAudioPlaybackBlocked(false);
    stopRingtone();
    unlockRemoteAudioGesture();
    try {
      const { stream } = await requestMicrophoneResilient();
      localStreamRef.current = stream;
      if (stream) {
        setMicBlockedReason(null);
        window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
      } else {
        setMicBlockedReason(
          'চ্যাট হেড বা ফ্লোটিং বাবলের কারণে মাইক্রোফোন অনুমতি আটকে আছে — আপনি কথা শুনতে পাবেন, নিচের বাটন দিয়ে মাইক্রোফোন চালু করুন।',
        );
        showToast(
          'মাইক্রোফোন অনুমতি আটকে আছে — শুনতে পাচ্ছেন, নিচ থেকে মাইক্রোফোন চালু করুন',
          'info',
        );
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      attachPeerHandlers(pc, () => incoming.id);
      pcRef.current = pc;

      // CRITICAL: setRemoteDescription(offer) MUST happen BEFORE attaching callee mic track
      // so the mic binds to the offer's negotiated audio transceiver instead of an orphan m-line.
      await pc.setRemoteDescription(
        new RTCSessionDescription({ type: 'offer', sdp: incoming.offerSdp }),
      );

      const audioTrack = stream?.getAudioTracks()[0] || null;
      const negotiatedAudioTransceiver =
        pc
          .getTransceivers?.()
          .find(
            (t) => t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio',
          ) || null;

      if (negotiatedAudioTransceiver) {
        negotiatedAudioTransceiver.direction = 'sendrecv';
        audioTransceiverRef.current = negotiatedAudioTransceiver;
        if (audioTrack) {
          await negotiatedAudioTransceiver.sender.replaceTrack(audioTrack);
        }
      } else if (stream && audioTrack) {
        const sender = pc.addTrack(audioTrack, stream);
        audioTransceiverRef.current =
          pc.getTransceivers?.().find((t) => t.sender === sender) || null;
      } else if (typeof pc.addTransceiver === 'function') {
        audioTransceiverRef.current = pc.addTransceiver('audio', { direction: 'sendrecv' });
      }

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
    unlockRemoteAudioGesture,
    showToast,
    attachPeerHandlers,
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
          window.dispatchEvent(new CustomEvent('cksb:dm-refresh-request'));
        }
        return;
      }

      // Incoming call for me when idle
      if (
        serverCall.calleeId === myId &&
        serverCall.status === 'ringing' &&
        phaseRef.current === 'idle'
      ) {
        setMinimized(false);
        setCallSession(serverCall);
        setPhase('incoming_ringing');
        startRingtone(true);
        return;
      }

      if (!current || current.id !== serverCall.id) return;

      setCallSession(serverCall);
      setLocalOnHold(
        serverCall.callerId === myId
          ? Boolean(serverCall.callerOnHold)
          : Boolean(serverCall.calleeOnHold),
      );

      // Caller received callee's answer
      if (
        serverCall.callerId === myId &&
        serverCall.status === 'active' &&
        serverCall.answerSdp &&
        pcRef.current &&
        !pcRef.current.remoteDescription
      ) {
        stopRingtone();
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
        msg.event === 'call:ended' ||
        msg.event === 'call:hold'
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
    if (!localStreamRef.current) {
      void retryMicrophoneInCall();
      return;
    }
    const nextMuted = !muted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted && !localOnHoldRef.current;
    }
    setMuted(nextMuted);
  };

  const toggleHold = async () => {
    const active = callSessionRef.current;
    if (!active || (phase !== 'active' && phase !== 'connecting')) return;
    const nextHold = !localOnHold;
    setLocalOnHold(nextHold);
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !nextHold && !mutedRef.current;
      }
    }
    if (isCloudSynced) {
      try {
        const res = await fetch(`/api/member-calls/${encodeURIComponent(active.id)}/hold`, {
          method: 'POST',
          headers: getMemberAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({ onHold: nextHold }),
        });
        const body = (await res.json().catch(() => null)) as {
          ok?: boolean;
          call?: MemberAudioCallSession;
        } | null;
        if (res.ok && body?.ok && body.call) {
          setCallSession(body.call);
        }
      } catch {
        // ignore transient network failure; optimistic hold stays applied locally
      }
    }
    showToast(nextHold ? 'কলটি হোল্ড করা হয়েছে' : 'কলটি পুনরায় চালু হয়েছে', 'info');
  };

  const toggleSpeaker = async () => {
    const nextSpeaker = !speakerOn;
    setSpeakerOn(nextSpeaker);

    const audioEl = remoteAudioRef.current as
      | (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> })
      | null;
    if (!audioEl) return;

    // 1. Try selecting speakerphone output device if supported by browser
    if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        const speakerDev = outputs.find((d) =>
          /speaker|লাউড|hands-?free|built-in/i.test(d.label),
        );
        const defaultDev = outputs.find((d) => d.deviceId === 'default') || outputs[0];
        const targetSink = nextSpeaker ? speakerDev?.deviceId : defaultDev?.deviceId;
        if (targetSink) {
          await audioEl.setSinkId(targetSink).catch(() => undefined);
        }
      } catch {
        // ignore unsupported sink switching
      }
    }

    // 2. Apply Web Audio gain boost (1.85x) ONLY once AudioContext is actively running,
    // so suspended AudioContext on mobile browsers never silences remote call audio.
    try {
      const stream = audioEl.srcObject as MediaStream | null;
      if (nextSpeaker && stream && !boostCtxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => undefined);
          }
          if (ctx.state === 'running') {
            const source = ctx.createMediaStreamSource(stream);
            const gain = ctx.createGain();
            gain.gain.value = 1.85;
            source.connect(gain);
            gain.connect(ctx.destination);
            boostCtxRef.current = ctx;
            boostGainRef.current = gain;
            audioEl.volume = 0.05; // prevent double-playback echo while GainNode carries boosted audio
          } else {
            void ctx.close().catch(() => undefined);
            audioEl.volume = 1;
          }
        }
      } else if (!nextSpeaker && boostCtxRef.current) {
        teardownLoudspeakerBoost();
        audioEl.volume = 1;
      } else if (boostGainRef.current) {
        if (boostCtxRef.current && boostCtxRef.current.state === 'suspended') {
          await boostCtxRef.current.resume().catch(() => undefined);
        }
        if (boostCtxRef.current?.state === 'running') {
          boostGainRef.current.gain.value = nextSpeaker ? 1.85 : 1.0;
          audioEl.volume = nextSpeaker ? 0.05 : 1;
        } else {
          teardownLoudspeakerBoost();
          audioEl.volume = 1;
        }
      }
    } catch {
      teardownLoudspeakerBoost();
      audioEl.volume = 1;
    }
  };

  if (!currentMemberAuth) return null;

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

  const statusText =
    phase === 'incoming_ringing'
      ? 'ইনকামিং অডিও কল...'
      : phase === 'outgoing_ringing'
        ? 'কল করা হচ্ছে...'
        : phase === 'connecting'
          ? 'সংযোগ হচ্ছে...'
          : localOnHold
            ? `কল হোল্ড · ${formatCallDurationBn(durationSec)}`
            : peerOnHold
              ? `হোল্ডে আছেন · ${formatCallDurationBn(durationSec)}`
              : formatCallDurationBn(durationSec);

  return (
    <>
      {/* Visually hidden (not display:none) audio element so mobile browsers never suspend WebRTC playback */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        className="sr-only pointer-events-none"
      />

      {phase !== 'idle' && callSession ? (
        minimized ? (
          /* Compact Minimized Call Bar */
          <div
            role="dialog"
            aria-label="অডিও কল (সংক্ষিপ্ত)"
            className="fixed bottom-20 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] max-w-xs rounded-2xl border border-white/15 bg-slate-900/95 backdrop-blur-md text-white shadow-2xl p-3.5 space-y-3 no-print"
          >
            <div className="flex items-center gap-3">
              {peerPhoto ? (
                <ResilientImage
                  src={peerPhoto}
                  alt={peerName}
                  className="w-11 h-11 rounded-full object-cover border-2 border-emerald-400 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-amber-700/80 text-white font-bold text-sm flex items-center justify-center border-2 border-amber-300/60 shrink-0">
                  {getInitials(peerName)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold truncate">{peerName}</p>
                <p className="text-xs text-emerald-300 font-medium tabular-nums truncate">
                  {statusText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMinimized(false)}
                aria-label="বড় স্ক্রিনে দেখুন"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>

            {audioPlaybackBlocked && phase !== 'incoming_ringing' ? (
              <button
                type="button"
                onClick={() => void attemptPlayRemoteAudio()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer shadow"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>কথা শুনতে ট্যাপ করুন</span>
              </button>
            ) : null}

            {micBlockedReason && phase !== 'incoming_ringing' ? (
              <div className="rounded-xl bg-amber-500/20 border border-amber-300/40 p-2 space-y-1.5">
                <p className="text-[11px] leading-snug text-amber-100">
                  বাবল/চ্যাট হেড থাকলে মাইক আটকে যেতে পারে — পাশে সরিয়ে চালু করুন।
                </p>
                <button
                  type="button"
                  disabled={micRetrying}
                  onClick={() => void retryMicrophoneInCall()}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${micRetrying ? 'animate-spin' : ''}`} />
                  <span>{micRetrying ? 'চেষ্টা চলছে...' : 'মাইক্রোফোন চালু করুন'}</span>
                </button>
              </div>
            ) : null}

            {phase === 'incoming_ringing' ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void endOrRejectCall('reject')}
                  className="inline-flex items-center justify-center gap-1.5 py-2 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>কেটে দিন</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void acceptIncomingCall()}
                  className="inline-flex items-center justify-center gap-1.5 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  <Phone className="w-4 h-4" />
                  <span>কল ধরুন</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'আনমিউট' : 'মিউট'}
                  className={`py-2 min-h-[40px] rounded-xl flex items-center justify-center cursor-pointer ${
                    muted ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  disabled={phase !== 'active' && phase !== 'connecting'}
                  onClick={() => void toggleHold()}
                  aria-label={localOnHold ? 'রিজিউম' : 'কল হোল্ড'}
                  className={`py-2 min-h-[40px] rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40 ${
                    localOnHold
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {localOnHold ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void toggleSpeaker()}
                  aria-label="লাউড স্পিকার"
                  className={`py-2 min-h-[40px] rounded-xl flex items-center justify-center cursor-pointer ${
                    speakerOn
                      ? 'bg-white text-slate-900'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {speakerOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void endOrRejectCall('end')}
                  aria-label="কল কাটুন"
                  className="py-2 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Full-Screen Messenger-Style Audio Call Overlay */
          <div
            role="dialog"
            aria-modal="true"
            aria-label="মেসেঞ্জার অডিও কল"
            style={{
              background:
                'linear-gradient(175deg, #6e5a3b 0%, #8e6c56 44%, #9a5458 100%)',
            }}
            className="fixed inset-0 z-50 flex flex-col justify-between text-white select-none no-print overflow-hidden"
          >
            {/* Subtle top-to-bottom atmospheric vignette for crisp contrast */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/35"
            />

            {/* Top bar: Minimize & call mode label */}
            <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-5 sm:pt-7">
              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="মিনিমাইজ করুন"
                title="মিনিমাইজ করুন"
                className="w-11 h-11 rounded-full bg-black/20 hover:bg-black/30 backdrop-blur-sm flex items-center justify-center transition-colors cursor-pointer"
              >
                <Minimize2 className="w-5 h-5" />
              </button>

              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/20 backdrop-blur-sm text-xs font-medium text-white/95">
                {speakerOn ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                    <span>লাউড স্পিকার চালু</span>
                  </>
                ) : (
                  <>
                    <Phone className="w-3.5 h-3.5 text-white/85" />
                    <span>নিরাপদ অডিও কল</span>
                  </>
                )}
              </div>

              <div className="w-11 h-11" aria-hidden="true" />
            </div>

            {/* Center Caller Identity + Status */}
            <div className="relative z-10 flex flex-col items-center text-center px-6 -mt-8">
              <div className="relative flex items-center justify-center mb-5">
                {phase === 'incoming_ringing' || phase === 'outgoing_ringing' ? (
                  <>
                    <span className="absolute w-36 h-36 sm:w-40 sm:h-40 rounded-full bg-white/15 animate-ping" />
                    <span className="absolute w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-white/15 animate-pulse" />
                  </>
                ) : null}
                {peerPhoto ? (
                  <ResilientImage
                    src={peerPhoto}
                    alt={peerName}
                    className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-[3px] border-white/35 shadow-2xl bg-slate-900"
                  />
                ) : (
                  <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-900/90 text-white font-bold text-3xl flex items-center justify-center border-[3px] border-white/35 shadow-2xl">
                    {getInitials(peerName)}
                  </div>
                )}
              </div>

              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white drop-shadow-sm">
                {peerName}
              </h2>
              <p className="text-xs text-white/80 mt-1 tabular-nums">সদস্য নং: {peerMemberNo}</p>

              <div className="mt-3 flex flex-col items-center gap-2">
                <p className="inline-flex items-center gap-2 text-sm sm:text-base font-medium text-white/95 drop-shadow-sm">
                  {phase === 'incoming_ringing' ? (
                    <PhoneIncoming className="w-4 h-4 animate-bounce text-emerald-300" />
                  ) : phase === 'outgoing_ringing' ? (
                    <PhoneCall className="w-4 h-4 animate-pulse text-amber-200" />
                  ) : phase === 'active' && !isEitherHold ? (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  ) : null}
                  <span className="tabular-nums">{statusText}</span>
                </p>

                {localOnHold ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-400/90 text-slate-950 text-xs font-bold shadow">
                    <Pause className="w-3.5 h-3.5" />
                    <span>আপনি কলটি হোল্ড করেছেন — মাইক্রোফোন ও শব্দ বন্ধ আছে</span>
                  </span>
                ) : peerOnHold ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-black/35 text-amber-200 border border-amber-300/40 text-xs font-semibold">
                    <Pause className="w-3.5 h-3.5" />
                    <span>অপর প্রান্ত কলটি হোল্ডে রেখেছে</span>
                  </span>
                ) : null}
              </div>
            </div>

            {/* Bottom Messenger-Style Circular Control Dock */}
            <div className="relative z-10 w-full max-w-md mx-auto px-5 pb-9 sm:pb-12 pt-4 space-y-4">
              {audioPlaybackBlocked && phase !== 'incoming_ringing' ? (
                <div className="rounded-2xl bg-emerald-500/20 backdrop-blur-md border border-emerald-300/50 p-3 text-center space-y-2 shadow-lg">
                  <p className="text-xs leading-relaxed text-emerald-100">
                    ব্রাউজার অটো-প্লে বন্ধ রেখেছে — অপর প্রান্তের কথা শুনতে নিচের বাটনে ট্যাপ করুন।
                  </p>
                  <button
                    type="button"
                    onClick={() => void attemptPlayRemoteAudio()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2 min-h-[38px] rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-bold shadow cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>সাউন্ড চালু করুন</span>
                  </button>
                </div>
              ) : null}

              {micBlockedReason && phase !== 'incoming_ringing' ? (
                <div className="rounded-2xl bg-black/40 backdrop-blur-md border border-amber-300/45 p-3.5 text-center space-y-2 shadow-lg">
                  <p className="text-xs leading-relaxed text-amber-100">
                    {micBlockedReason}
                  </p>
                  <button
                    type="button"
                    disabled={micRetrying}
                    onClick={() => void retryMicrophoneInCall()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[38px] rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold shadow cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${micRetrying ? 'animate-spin' : ''}`} />
                    <span>{micRetrying ? 'চালু করা হচ্ছে...' : 'মাইক্রোফোন চালু করুন'}</span>
                  </button>
                </div>
              ) : null}

              {phase === 'incoming_ringing' ? (
                <div className="flex items-center justify-center gap-12">
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void endOrRejectCall('reject')}
                      aria-label="কল কেটে দিন"
                      className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-xl transition-transform cursor-pointer disabled:opacity-60"
                    >
                      <PhoneOff className="w-7 h-7" />
                    </button>
                    <span className="text-xs font-semibold text-white/95">কেটে দিন</span>
                  </div>

                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void acceptIncomingCall()}
                      aria-label="কল ধরুন"
                      className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white flex items-center justify-center shadow-xl animate-pulse transition-transform cursor-pointer disabled:opacity-60"
                    >
                      <Phone className="w-7 h-7" />
                    </button>
                    <span className="text-xs font-semibold text-white/95">কল ধরুন</span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-3 sm:gap-5 justify-items-center">
                  {/* Mute */}
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={muted ? 'আনমিউট করুন' : 'মিউট করুন'}
                      className={`w-14 h-14 sm:w-15 sm:h-15 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-lg ${
                        muted
                          ? 'bg-white text-slate-900'
                          : 'bg-black/30 hover:bg-black/40 text-white backdrop-blur-md'
                      }`}
                    >
                      {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                    </button>
                    <span className="text-[11px] font-medium text-white/90">
                      {muted ? 'আনমিউট' : 'মিউট'}
                    </span>
                  </div>

                  {/* Call Hold */}
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      disabled={phase !== 'active' && phase !== 'connecting'}
                      onClick={() => void toggleHold()}
                      aria-label={localOnHold ? 'কল চালু করুন' : 'কল হোল্ড করুন'}
                      className={`w-14 h-14 sm:w-15 sm:h-15 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-lg disabled:opacity-45 ${
                        localOnHold
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-black/30 hover:bg-black/40 text-white backdrop-blur-md'
                      }`}
                    >
                      {localOnHold ? <Play className="w-6 h-6" /> : <Pause className="w-6 h-6" />}
                    </button>
                    <span className="text-[11px] font-medium text-white/90">
                      {localOnHold ? 'রিজিউম' : 'কল হোল্ড'}
                    </span>
                  </div>

                  {/* Loudspeaker */}
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleSpeaker()}
                      aria-label={speakerOn ? 'লাউড স্পিকার বন্ধ করুন' : 'লাউড স্পিকার চালু করুন'}
                      className={`w-14 h-14 sm:w-15 sm:h-15 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-lg ${
                        speakerOn
                          ? 'bg-white text-slate-900'
                          : 'bg-black/30 hover:bg-black/40 text-white backdrop-blur-md'
                      }`}
                    >
                      {speakerOn ? (
                        <Volume2 className="w-6 h-6" />
                      ) : (
                        <VolumeX className="w-6 h-6" />
                      )}
                    </button>
                    <span className="text-[11px] font-medium text-white/90">লাউড স্পিকার</span>
                  </div>

                  {/* End Call */}
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void endOrRejectCall('end')}
                      aria-label="কল কেটে দিন"
                      className="w-14 h-14 sm:w-15 sm:h-15 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 text-white flex items-center justify-center shadow-xl transition-transform cursor-pointer"
                    >
                      <PhoneOff className="w-6 h-6" />
                    </button>
                    <span className="text-[11px] font-medium text-white/90">কল কাটুন</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      ) : null}
    </>
  );
}
