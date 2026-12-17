import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Heart,
  Loader2,
  LogIn,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { CommunityComment, CommunityFeedResponse, CommunityPost } from '../types';
import { formatBnDate, getInitials, readImageFile, toBnDigits } from '../utils/bengali';
import {
  fetchWithAdaptiveTimeout,
  readCachedJsonFallback,
  writeCachedJsonFallback,
} from '../utils/networkAdaptive';
import { ResilientImage } from '../components/ResilientImage';
import { ConfirmActionModal } from '../components/ConfirmActionModal';

interface CommunityFeedPageProps {
  navigate: (path: string) => void;
}

const COMMUNITY_FEED_API = '/api/community/feed';

function formatRelativeTimeBn(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return formatBnDate(iso);
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'এইমাত্র';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${toBnDigits(mins)} মিনিট আগে`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${toBnDigits(hrs)} ঘণ্টা আগে`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${toBnDigits(days)} দিন আগে`;
  return formatBnDate(iso.slice(0, 10));
}

function formatDriveFreeBn(bytes: number): string {
  if (!bytes || bytes <= 0) return '০ MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${toBnDigits(Math.round(mb))} MB`;
  return `${toBnDigits((mb / 1024).toFixed(1))} GB`;
}

export function CommunityFeedPage({ navigate }: CommunityFeedPageProps) {
  const {
    currentMemberAuth,
    currentAdmin,
    getMemberAuthHeaders,
    getAuthHeaders,
    showToast,
  } = useStore();

  const [feed, setFeed] = useState<CommunityFeedResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Composer state
  const [postText, setPostText] = useState<string>('');
  const [postImages, setPostImages] = useState<string[]>([]);
  const [compresingImgs, setCompressingImgs] = useState<boolean>(false);
  const [posting, setPosting] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Per-post interactive states
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentBusyId, setCommentBusyId] = useState<string | null>(null);
  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'post'; id: string; label: string }
    | { kind: 'comment'; id: string; postId: string; label: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Lightbox viewer
  const [lightbox, setLightbox] = useState<{ urls: string[]; idx: number } | null>(null);

  const loadFeed = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      setErrorMsg('');
      let showedCache = false;
      try {
        const cached = await readCachedJsonFallback<CommunityFeedResponse>(COMMUNITY_FEED_API);
        if (cached && Array.isArray(cached.posts)) {
          setFeed(cached);
          setLoading(false);
          showedCache = true;
        }
      } catch {
        // ignore cache read errors
      }

      try {
        const res = await fetchWithAdaptiveTimeout(COMMUNITY_FEED_API, {
          credentials: 'include',
          headers: getMemberAuthHeaders(),
        });
        const data = (await res.json().catch(() => null)) as CommunityFeedResponse | null;
        if (!res.ok || !data) {
          throw new Error((data as any)?.error || 'কমিউনিটি ফিড লোড করা যায়নি');
        }
        setFeed(data);
        if (data.configured) {
          void writeCachedJsonFallback(COMMUNITY_FEED_API, data);
        }
      } catch (err: any) {
        if (!showedCache) {
          setErrorMsg(err?.message || 'নেটওয়ার্ক সমস্যার কারণে ফিড লোড করা যায়নি');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getMemberAuthHeaders],
  );

  useEffect(() => {
    void loadFeed(false);
  }, [loadFeed]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      else if (e.key === 'ArrowLeft') {
        setLightbox((prev) =>
          prev ? { ...prev, idx: (prev.idx - 1 + prev.urls.length) % prev.urls.length } : null,
        );
      } else if (e.key === 'ArrowRight') {
        setLightbox((prev) => (prev ? { ...prev, idx: (prev.idx + 1) % prev.urls.length } : null));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const posts = useMemo(() => feed?.posts || [], [feed]);

  const handleSelectPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const slots = Math.max(0, 4 - postImages.length);
    if (slots === 0) {
      showToast('একটি পোস্টে সর্বোচ্চ ৪টি ছবি যোগ করা যাবে', 'error');
      return;
    }
    const chosen = files.slice(0, slots);
    setCompressingImgs(true);
    try {
      const nextUrls: string[] = [];
      for (const file of chosen) {
        const res = await readImageFile(file, {
          maxDim: 1200,
          quality: 0.78,
          targetBytes: 185_000,
        });
        if (res.ok) {
          nextUrls.push(res.dataUrl);
        } else {
          showToast(res.error, 'error');
        }
      }
      if (nextUrls.length > 0) {
        setPostImages((prev) => [...prev, ...nextUrls].slice(0, 4));
      }
    } finally {
      setCompressingImgs(false);
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMemberAuth) {
      navigate('/member/login');
      return;
    }
    if (!postText.trim() && postImages.length === 0) {
      showToast('পোস্টের জন্য কিছু লিখুন বা ছবি যোগ করুন', 'error');
      return;
    }
    setPosting(true);
    try {
      const res = await fetch('/api/community/posts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getMemberAuthHeaders(),
        },
        body: JSON.stringify({
          text: postText.trim(),
          images: postImages,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'পোস্ট প্রকাশ করা যায়নি');
      }
      setPostText('');
      setPostImages([]);
      showToast('আপনার পোস্ট কমিউনিটি ফিডে প্রকাশিত হয়েছে!');
      if (data.post) {
        setFeed((prev) =>
          prev
            ? { ...prev, posts: [data.post as CommunityPost, ...prev.posts] }
            : prev,
        );
      } else {
        await loadFeed(true);
      }
    } catch (err: any) {
      showToast(err?.message || 'পোস্ট প্রকাশ করা যায়নি', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleToggleLike = async (post: CommunityPost) => {
    if (!currentMemberAuth) {
      showToast('লাইক দিতে সদস্য লগইন করুন', 'info');
      navigate('/member/login');
      return;
    }
    if (likeBusyId === post.id) return;
    setLikeBusyId(post.id);

    const prevLiked = post.likedByMe;
    const nextLiked = !prevLiked;
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((p) =>
              p.id === post.id
                ? {
                    ...p,
                    likedByMe: nextLiked,
                    likeCount: Math.max(0, p.likeCount + (nextLiked ? 1 : -1)),
                  }
                : p,
            ),
          }
        : prev,
    );

    try {
      const res = await fetch(`/api/community/posts/${encodeURIComponent(post.id)}/like`, {
        method: 'POST',
        credentials: 'include',
        headers: getMemberAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'লাইক আপডেট করা যায়নি');
      }
    } catch (err: any) {
      // Rollback on failure
      setFeed((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === post.id
                  ? {
                      ...p,
                      likedByMe: prevLiked,
                      likeCount: post.likeCount,
                    }
                  : p,
              ),
            }
          : prev,
      );
      showToast(err?.message || 'লাইক আপডেট করা যায়নি', 'error');
    } finally {
      setLikeBusyId(null);
    }
  };

  const handleSubmitComment = async (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!currentMemberAuth) {
      navigate('/member/login');
      return;
    }
    const text = (commentDrafts[postId] || '').trim();
    if (!text) return;
    setCommentBusyId(postId);
    try {
      const res = await fetch(`/api/community/posts/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getMemberAuthHeaders(),
        },
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.comment) {
        throw new Error(data?.error || 'কমেন্ট যোগ করা যায়নি');
      }
      const newComment = data.comment as CommunityComment;
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      setExpandedComments((prev) => ({ ...prev, [postId]: true }));
      setFeed((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === postId
                  ? {
                      ...p,
                      commentCount: p.commentCount + 1,
                      comments: [...p.comments, newComment],
                    }
                  : p,
              ),
            }
          : prev,
      );
    } catch (err: any) {
      showToast(err?.message || 'কমেন্ট যোগ করা যায়নি', 'error');
    } finally {
      setCommentBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const headers = currentAdmin ? getAuthHeaders() : getMemberAuthHeaders();
      const endpoint =
        deleteTarget.kind === 'post'
          ? `/api/community/posts/${encodeURIComponent(deleteTarget.id)}`
          : `/api/community/comments/${encodeURIComponent(deleteTarget.id)}`;
      const res = await fetch(endpoint, {
        method: 'DELETE',
        credentials: 'include',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'মুছে ফেলা যায়নি');
      }
      if (deleteTarget.kind === 'post') {
        setFeed((prev) =>
          prev
            ? { ...prev, posts: prev.posts.filter((p) => p.id !== deleteTarget.id) }
            : prev,
        );
        showToast('পোস্ট মুছে ফেলা হয়েছে');
      } else {
        setFeed((prev) =>
          prev
            ? {
                ...prev,
                posts: prev.posts.map((p) =>
                  p.id === deleteTarget.postId
                    ? {
                        ...p,
                        commentCount: Math.max(0, p.commentCount - 1),
                        comments: p.comments.filter((c) => c.id !== deleteTarget.id),
                      }
                    : p,
                ),
              }
            : prev,
        );
        showToast('কমেন্ট মুছে ফেলা হয়েছে');
      }
      setDeleteTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'মুছে ফেলা যায়নি', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="py-8 sm:py-12 bg-slate-50/70 min-h-[75vh]">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Page Header */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-blue-700 mb-1">সদস্য আড্ডা ও মুহূর্ত</p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              কমিউনিটি ফিড
            </h1>
            {feed?.configured ? (
              <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Google Drive ও Sheets দ্বারা চালিত · {toBnDigits(feed.driveCount)} টি ড্রাইভ (খালি{' '}
                  {formatDriveFreeBn(feed.totalFreeBytes)})
                </span>
              </p>
            ) : null}
          </div>

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadFeed(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-60"
          >
            {refreshing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>রিফ্রেশ</span>
          </button>
        </div>

        {/* Loading State */}
        {loading && !feed ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-blue-700 mx-auto" />
            <p className="text-sm text-slate-600">কমিউনিটি ফিড লোড হচ্ছে...</p>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-red-200 bg-white p-8 text-center space-y-3">
            <p className="text-sm font-medium text-red-700">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadFeed(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : feed && !feed.configured ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
              <Cloud className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              কমিউনিটি ফিড এখনো সংযুক্ত করা হয়নি
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
              এডমিন প্যানেলের <strong>“ড্রাইভ ও ফিড”</strong> ট্যাব থেকে অন্তত ১টি Google Drive ও Google Sheet অ্যাকাউন্ট যুক্ত করলেই ফিড সাথে সাথে চালু হয়ে যাবে।
            </p>
            {currentAdmin ? (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>এডমিন প্যানেলে যান</span>
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Composer Card */}
            {currentMemberAuth ? (
              <form
                onSubmit={handlePublishPost}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 border border-slate-200">
                    {currentMemberAuth.photoVisible && currentMemberAuth.photoUrl ? (
                      <ResilientImage
                        src={currentMemberAuth.photoUrl}
                        alt={currentMemberAuth.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{getInitials(currentMemberAuth.name)}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 mb-1.5">
                      {currentMemberAuth.name}{' '}
                      <span className="font-normal text-slate-500">
                        (সদস্য নং {toBnDigits(currentMemberAuth.memberNo)})
                      </span>
                    </p>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={postText}
                      onChange={(e) => setPostText(e.target.value)}
                      placeholder="সংগঠনের কোনো কথা, অভিজ্ঞতা বা ছবি শেয়ার করুন..."
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-600 focus:outline-none resize-none"
                    />
                  </div>
                </div>

                {postImages.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pl-0 sm:pl-13">
                    {postImages.map((src, idx) => (
                      <div
                        key={idx}
                        className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
                      >
                        <img
                          src={src}
                          alt={`নির্বাচিত ছবি ${toBnDigits(idx + 1)}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPostImages((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="ছবি সরান"
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={(e) => void handleSelectPhotos(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={compresingImgs || posting || postImages.length >= 4}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {compresingImgs ? (
                        <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                      ) : (
                        <Camera className="w-4 h-4 text-blue-700" />
                      )}
                      <span>
                        {compresingImgs
                          ? 'ছবি প্রস্তুত হচ্ছে...'
                          : `ছবি যোগ করুন (${toBnDigits(postImages.length)}/৪)`}
                      </span>
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={posting || compresingImgs || (!postText.trim() && postImages.length === 0)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {posting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{posting ? 'প্রকাশ হচ্ছে...' : 'পোস্ট করুন'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    পোস্ট করতে বা লাইক-কমেন্ট দিতে সদস্য লগইন করুন
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    সকল নিবন্ধিত সদস্য এখানে ছবি ও অনুভূতি শেয়ার করতে পারবেন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/member/login')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>সদস্য লগইন</span>
                </button>
              </div>
            )}

            {/* Posts List */}
            {posts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">এখনো কোনো পোস্ট নেই</p>
                <p className="text-xs text-slate-500">প্রথম পোস্টটি শেয়ার করে আড্ডা শুরু করুন!</p>
              </div>
            ) : (
              <div className="space-y-5">
                {posts.map((post) => {
                  const canDeletePost =
                    Boolean(currentAdmin) ||
                    (Boolean(currentMemberAuth) && currentMemberAuth?.id === post.memberId);
                  const commentsOpen = Boolean(expandedComments[post.id]) || post.comments.length > 0 && post.comments.length <= 2;

                  return (
                    <article
                      key={post.id}
                      className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
                    >
                      {/* Post Header */}
                      <div className="p-4 sm:p-5 pb-3 flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => navigate(`/member/${encodeURIComponent(post.memberNo || post.memberId)}`)}
                          className="flex items-center gap-3 text-left min-w-0 cursor-pointer group"
                        >
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0 border border-slate-200">
                            {post.memberPhoto ? (
                              <ResilientImage
                                src={post.memberPhoto}
                                alt={post.memberName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span>{getInitials(post.memberName)}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 group-hover:text-blue-700 truncate">
                              {post.memberName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              সদস্য {toBnDigits(post.memberNo)}
                              {post.memberArea ? ` · ${post.memberArea}` : ''} ·{' '}
                              {formatRelativeTimeBn(post.createdAt)}
                            </p>
                          </div>
                        </button>

                        {canDeletePost ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'post',
                                id: post.id,
                                label: post.memberName,
                              })
                            }
                            aria-label="পোস্ট মুছুন"
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ) : null}
                      </div>

                      {/* Post Body */}
                      {post.text ? (
                        <div className="px-4 sm:px-5 pb-3">
                          <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line break-words">
                            {post.text}
                          </p>
                        </div>
                      ) : null}

                      {/* Media Grid */}
                      {post.media.length > 0 ? (
                        <div
                          className={`grid gap-1 bg-slate-100 border-y border-slate-100 ${
                            post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                          }`}
                        >
                          {post.media.map((m, idx) => (
                            <button
                              key={`${m.nodeId}-${m.fileId}`}
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  urls: post.media.map((item) => item.url),
                                  idx,
                                })
                              }
                              className={`relative overflow-hidden bg-slate-100 cursor-zoom-in ${
                                post.media.length === 1 ? 'max-h-[460px]' : 'aspect-square'
                              }`}
                            >
                              <ResilientImage
                                src={m.url}
                                alt={`${post.memberName}-এর ছবি`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Actions Row */}
                      <div className="px-4 sm:px-5 py-2.5 border-t border-slate-100 flex items-center gap-4">
                        <button
                          type="button"
                          disabled={likeBusyId === post.id}
                          onClick={() => void handleToggleLike(post)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            post.likedByMe
                              ? 'bg-red-50 text-red-600'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Heart
                            className={`w-4 h-4 ${post.likedByMe ? 'fill-red-600 text-red-600' : ''}`}
                          />
                          <span>
                            {post.likeCount > 0 ? `${toBnDigits(post.likeCount)} লাইক` : 'লাইক'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedComments((prev) => ({
                              ...prev,
                              [post.id]: !commentsOpen,
                            }))
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>
                            {post.commentCount > 0
                              ? `${toBnDigits(post.commentCount)} কমেন্ট`
                              : 'কমেন্ট'}
                          </span>
                        </button>
                      </div>

                      {/* Comments Section */}
                      {commentsOpen || currentMemberAuth ? (
                        <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-t border-slate-100 space-y-3">
                          {post.comments.length > 0 ? (
                            <div className="space-y-2.5">
                              {(expandedComments[post.id]
                                ? post.comments
                                : post.comments.slice(-2)
                              ).map((c) => {
                                const canDeleteComment =
                                  Boolean(currentAdmin) ||
                                  (Boolean(currentMemberAuth) &&
                                    (currentMemberAuth?.id === c.memberId ||
                                      currentMemberAuth?.id === post.memberId));
                                return (
                                  <div key={c.id} className="flex items-start gap-2.5">
                                    <div className="w-7 h-7 rounded-full overflow-hidden bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-[10px] shrink-0 border border-slate-200 mt-0.5">
                                      {c.memberPhoto ? (
                                        <ResilientImage
                                          src={c.memberPhoto}
                                          alt={c.memberName}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <span>{getInitials(c.memberName)}</span>
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0 rounded-xl bg-white border border-slate-200 px-3 py-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-900 truncate">
                                          {c.memberName}
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <span className="text-[10px] text-slate-400">
                                            {formatRelativeTimeBn(c.createdAt)}
                                          </span>
                                          {canDeleteComment ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setDeleteTarget({
                                                  kind: 'comment',
                                                  id: c.id,
                                                  postId: post.id,
                                                  label: c.memberName,
                                                })
                                              }
                                              aria-label="কমেন্ট মুছুন"
                                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          ) : null}
                                        </div>
                                      </div>
                                      <p className="text-xs text-slate-700 mt-0.5 break-words whitespace-pre-line">
                                        {c.text}
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                              {!expandedComments[post.id] && post.comments.length > 2 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedComments((prev) => ({ ...prev, [post.id]: true }))
                                  }
                                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  সব {toBnDigits(post.comments.length)} টি কমেন্ট দেখুন
                                </button>
                              ) : null}
                            </div>
                          ) : null}

                          {currentMemberAuth ? (
                            <form
                              onSubmit={(e) => void handleSubmitComment(post.id, e)}
                              className="flex items-center gap-2"
                            >
                              <input
                                type="text"
                                maxLength={600}
                                value={commentDrafts[post.id] || ''}
                                onChange={(e) =>
                                  setCommentDrafts((prev) => ({
                                    ...prev,
                                    [post.id]: e.target.value,
                                  }))
                                }
                                placeholder="আপনার কমেন্ট লিখুন..."
                                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:border-blue-600 focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={
                                  commentBusyId === post.id ||
                                  !(commentDrafts[post.id] || '').trim()
                                }
                                className="px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer shrink-0"
                              >
                                {commentBusyId === post.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  'পাঠান'
                                )}
                              </button>
                            </form>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Fullscreen Lightbox */}
      {lightbox ? (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="বন্ধ করুন"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {lightbox.urls.length > 1 ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((prev) =>
                    prev
                      ? { ...prev, idx: (prev.idx - 1 + prev.urls.length) % prev.urls.length }
                      : null,
                  );
                }}
                aria-label="আগের ছবি"
                className="absolute left-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((prev) =>
                    prev ? { ...prev, idx: (prev.idx + 1) % prev.urls.length } : null,
                  );
                }}
                aria-label="পরের ছবি"
                className="absolute right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          ) : null}
          <img
            src={lightbox.urls[lightbox.idx]}
            alt="বড় ছবি"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[94vw] object-contain rounded-lg"
          />
        </div>
      ) : null}

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'post' ? 'পোস্ট মুছে ফেলুন' : 'কমেন্ট মুছে ফেলুন'}
        message={
          deleteTarget?.kind === 'post'
            ? 'আপনি কি এই পোস্ট এবং এর সাথে থাকা ছবি ও কমেন্টগুলো স্থায়ীভাবে মুছে ফেলতে চান?'
            : 'আপনি কি এই কমেন্টটি মুছে ফেলতে চান?'
        }
        confirmLabel="হ্যাঁ, মুছুন"
        cancelLabel="না"
        tone="danger"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </section>
  );
}
