import React from 'react';
import { Send } from 'lucide-react';
import { LetterDesignId } from '../types';

export interface LetterDesignMeta {
  id: LetterDesignId;
  label: string;
  swatchBg: string;
  swatchAccent: string;
}

export const LETTER_DESIGNS: LetterDesignMeta[] = [
  {
    id: 'notebook',
    label: 'খাতার পাতা',
    swatchBg: '#F1F3F5',
    swatchAccent: '#9AC0C8',
  },
  {
    id: 'taped_parchment',
    label: 'টেপ কাগজ',
    swatchBg: '#E6D8BF',
    swatchAccent: '#B59B76',
  },
  {
    id: 'airmail',
    label: 'উড়ো চিঠি',
    swatchBg: '#F4F8FF',
    swatchAccent: '#B91C1C',
  },
  {
    id: 'handmade_stone',
    label: 'হাতে তৈরি কাগজ',
    swatchBg: '#DCDAD3',
    swatchAccent: '#8C887D',
  },
  {
    id: 'midnight_diary',
    label: 'রাতের ডায়েরি',
    swatchBg: '#192238',
    swatchAccent: '#D4AF63',
  },
];

export function getLetterDesignLabel(id?: string): string {
  return LETTER_DESIGNS.find((d) => d.id === id)?.label || 'খাতার পাতা';
}

interface TornEdgeWrapperProps {
  children: React.ReactNode;
  bgColor: string;
  texture?: 'stone' | 'parchment';
  taped?: boolean;
}

function TornPaperShell({ children, bgColor, texture, taped = false }: TornEdgeWrapperProps) {
  const textureStyle: React.CSSProperties =
    texture === 'stone'
      ? {
          backgroundColor: bgColor,
          backgroundImage:
            'radial-gradient(rgba(0,0,0,0.035) 1px, transparent 0), radial-gradient(rgba(255,255,255,0.22) 1px, transparent 0)',
          backgroundSize: '18px 18px, 13px 13px',
          backgroundPosition: '0 0, 7px 9px',
        }
      : {
          backgroundColor: bgColor,
          backgroundImage:
            'radial-gradient(rgba(120,86,44,0.04) 1px, transparent 0), linear-gradient(135deg, rgba(255,255,255,0.16), rgba(145,108,62,0.08))',
          backgroundSize: '20px 20px, 100% 100%',
        };

  return (
    <div className="relative mx-auto w-full">
      {taped ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -left-4 z-20 h-6 w-20 -rotate-36 rounded-[2px] border border-white/40 bg-[#F5ECD9]/75 shadow-xs backdrop-blur-[1px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-2.5 -right-4 z-20 h-6 w-20 -rotate-36 rounded-[2px] border border-white/40 bg-[#F5ECD9]/75 shadow-xs backdrop-blur-[1px]"
          />
        </>
      ) : null}

      <div
        className="relative overflow-hidden shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)]"
        style={{
          ...textureStyle,
          borderRadius: '3px',
          clipPath:
            'polygon(0.6% 0.8%, 7% 0.2%, 14% 1%, 22% 0.2%, 31% 0.9%, 40% 0.2%, 51% 0.9%, 62% 0.2%, 73% 0.9%, 85% 0.2%, 94% 0.9%, 99.4% 0.4%, 99.8% 12%, 99.1% 24%, 99.7% 37%, 99.1% 50%, 99.8% 63%, 99.2% 77%, 99.7% 90%, 99.2% 99.2%, 91% 99.6%, 81% 98.9%, 70% 99.7%, 59% 98.9%, 48% 99.6%, 37% 98.9%, 26% 99.6%, 15% 98.9%, 6% 99.6%, 0.5% 99%, 0.1% 87%, 0.7% 74%, 0.1% 61%, 0.7% 47%, 0.1% 34%, 0.7% 20%, 0.1% 9%)',
        }}
      >
        {children}
      </div>
    </div>
  );
}

interface AirmailShellProps {
  children: React.ReactNode;
  compactFit?: boolean;
}

function AirmailShell({ children, compactFit = false }: AirmailShellProps) {
  return (
    <div
      className="relative mx-auto w-full rounded-sm p-[9px] sm:p-[11px] shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)]"
      style={{
        background:
          'repeating-linear-gradient(135deg, #B91C1C 0px, #B91C1C 14px, #FFFFFF 14px, #FFFFFF 24px, #1E3A8A 24px, #1E3A8A 38px, #FFFFFF 38px, #FFFFFF 48px)',
      }}
    >
      <div
        className={`relative overflow-hidden ${compactFit ? '' : 'min-h-[340px]'}`}
        style={{
          background: 'linear-gradient(180deg, #EAF1FA 0%, #F8FAFF 45%, #FFFFFF 100%)',
        }}
      >
        {/* Top-right circular postal seal */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-3 right-3 sm:top-4 sm:right-4 z-10 w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-[#8B9EC2]/65 flex flex-col items-center justify-center text-[#7085AD]/75 -rotate-12 select-none"
        >
          <div className="w-[82%] h-[82%] rounded-full border border-[#8B9EC2]/50 flex flex-col items-center justify-center px-1">
            <span className="text-[8px] sm:text-[9px] font-bold tracking-wider">CHIRKUMAR</span>
            <span className="w-8 h-[1px] bg-[#8B9EC2]/60 my-0.5" />
            <span className="w-8 h-[1px] bg-[#8B9EC2]/60 mb-0.5" />
            <span className="text-[9px] font-semibold">চিঠি</span>
          </div>
        </div>

        <div className="relative z-20 pb-9">{children}</div>

        {/* Bottom-left airmail signature */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-4 sm:left-6 z-10 flex items-center gap-1.5 text-[#5D739B] text-xs font-semibold select-none"
        >
          <Send className="w-3.5 h-3.5 -rotate-12" />
          <span>উড়ো চিঠি</span>
        </div>
      </div>
    </div>
  );
}

interface NotebookShellProps {
  children: React.ReactNode;
  linePitchPx?: number;
  compactFit?: boolean;
}

function NotebookShell({ children, linePitchPx = 34, compactFit = false }: NotebookShellProps) {
  const lineEnd = Math.max(20, linePitchPx - 1);
  return (
    <div
      className={`relative mx-auto w-full rounded-[2px] shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)] overflow-hidden ${
        compactFit ? '' : 'min-h-[340px]'
      }`}
      style={{
        backgroundColor: '#EFF1F4',
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent ${lineEnd}px, #CBD3DF ${lineEnd}px, #CBD3DF ${linePitchPx}px)`,
        backgroundPosition: '0 14px',
      }}
    >
      {/* Left notebook vertical margin rule */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 left-[14%] sm:left-[13%] w-[2px] bg-[#96BBC4]"
      />
      <div className="relative z-10 pl-[17%] sm:pl-[16%] pr-5 sm:pr-7 py-5">{children}</div>
    </div>
  );
}

interface MidnightShellProps {
  children: React.ReactNode;
  compactFit?: boolean;
}

function MidnightDiaryShell({ children, compactFit = false }: MidnightShellProps) {
  return (
    <div
      className={`relative mx-auto w-full rounded-md bg-[#161E31] p-2.5 sm:p-3 shadow-[0_18px_42px_-12px_rgba(0,0,0,0.75)] ${
        compactFit ? '' : 'min-h-[340px]'
      }`}
    >
      <div
        className={`rounded-sm border border-[#C9A86A]/45 p-4 sm:p-6 ${
          compactFit ? '' : 'min-h-[320px]'
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function wrapWithStationery(
  designId: LetterDesignId,
  content: React.ReactNode,
  notebookLinePitchPx = 34,
  compactFit = false,
) {
  switch (designId) {
    case 'taped_parchment':
      return (
        <TornPaperShell bgColor="#E6D8BF" texture="parchment" taped>
          <div className={`${compactFit ? '' : 'min-h-[340px]'} px-6 sm:px-9 py-6 sm:py-7`}>
            {content}
          </div>
        </TornPaperShell>
      );
    case 'airmail':
      return (
        <AirmailShell compactFit={compactFit}>
          <div className="px-6 sm:px-8 pt-6 pb-3">{content}</div>
        </AirmailShell>
      );
    case 'handmade_stone':
      return (
        <TornPaperShell bgColor="#DCDAD3" texture="stone">
          <div className={`${compactFit ? '' : 'min-h-[340px]'} px-6 sm:px-9 py-6 sm:py-7`}>
            {content}
          </div>
        </TornPaperShell>
      );
    case 'midnight_diary':
      return <MidnightDiaryShell compactFit={compactFit}>{content}</MidnightDiaryShell>;
    case 'notebook':
    default:
      return (
        <NotebookShell linePitchPx={notebookLinePitchPx} compactFit={compactFit}>
          {content}
        </NotebookShell>
      );
  }
}

function getLetterTypography(textLength: number, designId: LetterDesignId) {
  if (textLength > 850) {
    return {
      body: 'text-xs sm:text-[13px]',
      lineHeight: designId === 'notebook' ? 'leading-[24px]' : 'leading-[22px]',
      greeting: 'text-[13px] sm:text-sm',
      sig: 'text-xs sm:text-[13px]',
      notebookPitchPx: 24,
    };
  }
  if (textLength > 420) {
    return {
      body: 'text-[13.5px] sm:text-[14.5px]',
      lineHeight: designId === 'notebook' ? 'leading-[28px]' : 'leading-[25px]',
      greeting: 'text-sm sm:text-[15px]',
      sig: 'text-xs sm:text-sm',
      notebookPitchPx: 28,
    };
  }
  if (textLength > 180) {
    return {
      body: 'text-[15px] sm:text-base',
      lineHeight: designId === 'notebook' ? 'leading-[34px]' : 'leading-[28px]',
      greeting: 'text-[15px] sm:text-base',
      sig: 'text-sm',
      notebookPitchPx: 34,
    };
  }
  return {
    body: 'text-base sm:text-[18px]',
    lineHeight: designId === 'notebook' ? 'leading-[34px]' : 'leading-[31px]',
    greeting: 'text-base sm:text-[18px]',
    sig: 'text-sm sm:text-base',
    notebookPitchPx: 34,
  };
}

function getPaperInkColors(designId: LetterDesignId) {
  if (designId === 'midnight_diary') {
    return {
      text: 'text-[#F5EFE2]',
      placeholder: 'placeholder:text-[#9CA8C2]',
      muted: 'text-[#C9A86A]',
      signBorder: 'border-[#C9A86A]/30',
    };
  }
  if (designId === 'taped_parchment') {
    return {
      text: 'text-[#3A2B1C]',
      placeholder: 'placeholder:text-[#86725B]',
      muted: 'text-[#6A553D]',
      signBorder: 'border-[#B9A489]/50',
    };
  }
  if (designId === 'airmail') {
    return {
      text: 'text-[#1E293B]',
      placeholder: 'placeholder:text-[#7085AD]',
      muted: 'text-[#475569]',
      signBorder: 'border-slate-300/70',
    };
  }
  if (designId === 'handmade_stone') {
    return {
      text: 'text-[#262626]',
      placeholder: 'placeholder:text-[#78756C]',
      muted: 'text-[#57544C]',
      signBorder: 'border-[#BDB9AE]',
    };
  }
  return {
    text: 'text-[#1F2532]',
    placeholder: 'placeholder:text-[#7D8596]',
    muted: 'text-[#475569]',
    signBorder: 'border-slate-300/80',
  };
}

interface LetterPaperEditorProps {
  designId: LetterDesignId;
  message: string;
  onMessageChange: (val: string) => void;
  senderName: string;
  onSenderNameChange: (val: string) => void;
  recipientName: string;
}

export function LetterPaperEditor({
  designId,
  message,
  onMessageChange,
  senderName,
  onSenderNameChange,
  recipientName,
}: LetterPaperEditorProps) {
  const ink = getPaperInkColors(designId);
  const typo = getLetterTypography(message.length, designId);

  const inner = (
    <div className="flex flex-col justify-between min-h-[280px] space-y-5">
      <div className="space-y-2">
        <p className={`${typo.greeting} font-semibold ${ink.text}`}>
          প্রিয় {recipientName},
        </p>
        <textarea
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
          maxLength={2000}
          rows={message.length > 420 ? 9 : 7}
          placeholder="এখানে লিখুন..."
          aria-label="আপনার চিঠি লিখুন"
          className={`w-full resize-none bg-transparent ${typo.body} ${typo.lineHeight} focus:outline-none ${ink.text} ${ink.placeholder}`}
        />
      </div>

      <div className={`pt-3 border-t ${ink.signBorder} flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
        <div className="flex items-center gap-2 flex-1">
          <span className={`text-sm font-semibold shrink-0 ${ink.muted}`}>ইতি,</span>
          <input
            type="text"
            value={senderName}
            onChange={(e) => onSenderNameChange(e.target.value)}
            maxLength={80}
            placeholder="আপনার নাম (যেমন: অজানা শুভাকাঙ্ক্ষী)"
            aria-label="প্রেরকের নাম"
            className={`w-full bg-transparent text-sm sm:text-base font-semibold focus:outline-none ${ink.text} ${ink.placeholder}`}
          />
        </div>
        <button
          type="button"
          onClick={() => onSenderNameChange('আপনার অজানা শুভাকাঙ্ক্ষী')}
          className={`text-[11px] font-semibold underline shrink-0 cursor-pointer self-start sm:self-auto ${ink.muted}`}
        >
          অজানা নাম দিন
        </button>
      </div>
    </div>
  );

  return wrapWithStationery(designId, inner, typo.notebookPitchPx);
}

interface LetterPaperShowcaseProps {
  designId?: LetterDesignId;
  senderName: string;
  recipientName: string;
  message: string;
  replyText?: string | null;
  recipientLetterUrl: string;
  onOpenRecipientLink?: () => void;
}

/**
 * Full dark-stage Chithi card presentation (mirrors the Chithi.me rendered letter card aesthetic)
 */
export function LetterPaperShowcase({
  designId = 'notebook',
  senderName,
  recipientName,
  message,
  replyText,
  recipientLetterUrl,
  onOpenRecipientLink,
}: LetterPaperShowcaseProps) {
  const ink = getPaperInkColors(designId);
  const combinedLength = message.length + (replyText ? replyText.length : 0);
  const typo = getLetterTypography(combinedLength, designId);

  const paperContent = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className={`${typo.greeting} font-semibold ${ink.text}`}>
          প্রিয় {recipientName},
        </p>
        <div
          className={`${typo.body} ${typo.lineHeight} whitespace-pre-line break-words ${ink.text}`}
        >
          {message}
        </div>
      </div>

      <div className="pt-1 text-center space-y-0.5">
        <p className={`${typo.sig} font-semibold ${ink.text}`}>ইতি</p>
        <p className={`${typo.greeting} font-bold ${ink.text}`}>{senderName}</p>
      </div>

      {replyText ? (
        <div className={`pt-4 border-t ${ink.signBorder} space-y-1`}>
          <p className={`text-xs sm:text-sm font-bold ${ink.muted}`}>
            {recipientName}-এর উত্তর:
          </p>
          <p className={`${typo.body} ${typo.lineHeight} whitespace-pre-line break-words ${ink.text}`}>
            {replyText}
          </p>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="rounded-2xl bg-[#0F1424] px-4 py-7 sm:px-8 sm:py-9 space-y-6">
      <div className="max-w-lg mx-auto">
        {wrapWithStationery(designId, paperContent, typo.notebookPitchPx, true)}
      </div>

      {/* Recipient Chithi Link + Brand Footer directly below the paper card */}
      <div className="max-w-lg mx-auto pt-2 flex flex-col items-center text-center gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-300">চিঠি লিখুন</p>
          {onOpenRecipientLink ? (
            <button
              type="button"
              onClick={onOpenRecipientLink}
              className="text-xs sm:text-sm font-mono text-blue-300 hover:text-blue-200 underline break-all cursor-pointer"
            >
              {recipientLetterUrl}
            </button>
          ) : (
            <a
              href={recipientLetterUrl}
              className="text-xs sm:text-sm font-mono text-blue-300 hover:text-blue-200 underline break-all"
            >
              {recipientLetterUrl}
            </a>
          )}
        </div>

        <div className="pt-2 flex items-center gap-2.5 text-slate-400">
          <span className="w-7 h-7 rounded-lg bg-indigo-500 text-white flex items-center justify-center shadow-xs">
            <Send className="w-3.5 h-3.5" />
          </span>
          <div className="text-left leading-tight">
            <p className="text-xs font-bold text-white">চিরকুমার চিঠি</p>
            <p className="text-[10px] text-slate-400">চিরকুমার সংঘ বাংলাদেশ</p>
          </div>
        </div>
      </div>
    </div>
  );
}
