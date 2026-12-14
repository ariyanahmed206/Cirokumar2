import { useMemo, useState } from 'react';
import { BookOpen, Printer, ScrollText, Search } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_CONSTITUTION_TEXT } from '../data/constitution';

interface ClauseItem {
  heading?: string;
  paragraphs: string[];
  bullets: string[];
}

interface ChapterSection {
  id: string;
  title: string;
  clauses: ClauseItem[];
}

interface ParsedConstitution {
  headerLines: string[];
  chapters: ChapterSection[];
  signatoryLines: string[];
}

function parseConstitutionText(rawText: string): ParsedConstitution {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const headerLines: string[] = [];
  const chapters: ChapterSection[] = [];
  const signatoryLines: string[] = [];

  let currentChapter: ChapterSection | null = null;
  let currentClause: ClauseItem | null = null;
  let inSignatories = false;
  let startedBody = false;

  const ensureChapter = (fallbackTitle = 'মূল বিধান') => {
    if (!currentChapter) {
      currentChapter = {
        id: `chapter-${chapters.length + 1}`,
        title: fallbackTitle,
        clauses: [],
      };
      chapters.push(currentChapter);
    }
    return currentChapter;
  };

  const ensureClause = () => {
    const ch = ensureChapter();
    if (!currentClause) {
      currentClause = { paragraphs: [], bullets: [] };
      ch.clauses.push(currentClause);
    }
    return currentClause;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (!inSignatories && /^(অনুমোদন ও স্বাক্ষর|গঠনতন্ত্র অনুমোদন ও স্বাক্ষরপত্র)/.test(trimmed)) {
      inSignatories = true;
      signatoryLines.push(trimmed);
      continue;
    }

    if (inSignatories) {
      signatoryLines.push(trimmed);
      continue;
    }

    const isChapterHeading =
      /^[^\n]*অধ্যায়\s*:/.test(trimmed) || /^অধ্যায়\s+[০-৯0-9]+/.test(trimmed);
    const isClauseHeading = /^ধারা\s+[০-৯0-9]+[।.:]?/.test(trimmed);

    if (isChapterHeading) {
      startedBody = true;
      currentChapter = {
        id: `chapter-${chapters.length + 1}`,
        title: trimmed,
        clauses: [],
      };
      chapters.push(currentChapter);
      currentClause = null;
      continue;
    }

    if (isClauseHeading) {
      startedBody = true;
      const ch = ensureChapter();
      currentClause = {
        heading: trimmed,
        paragraphs: [],
        bullets: [],
      };
      ch.clauses.push(currentClause);
      continue;
    }

    if (!startedBody) {
      headerLines.push(trimmed);
      continue;
    }

    const clause = ensureClause();
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      clause.bullets.push(trimmed.replace(/^[-•]\s+/, '').trim());
    } else if (/^\s{2,}/.test(lines[i]) && clause.bullets.length > 0) {
      // Continuation line of the previous bullet item
      clause.bullets[clause.bullets.length - 1] = `${clause.bullets[clause.bullets.length - 1]} ${trimmed}`;
    } else {
      clause.paragraphs.push(trimmed);
    }
  }

  return { headerLines, chapters, signatoryLines };
}

export function ConstitutionPage() {
  const { state } = useStore();
  const [query, setQuery] = useState('');

  const rawText = (state.settings.constitution || '').trim() || DEFAULT_CONSTITUTION_TEXT;
  const parsed = useMemo(() => parseConstitutionText(rawText), [rawText]);

  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return parsed.chapters;
    return parsed.chapters
      .map((ch) => {
        const chapterMatch = ch.title.toLowerCase().includes(q);
        if (chapterMatch) return ch;
        const matchedClauses = ch.clauses.filter((cl) => {
          const text = [cl.heading || '', ...cl.paragraphs, ...cl.bullets].join(' ').toLowerCase();
          return text.includes(q);
        });
        return matchedClauses.length > 0 ? { ...ch, clauses: matchedClauses } : null;
      })
      .filter((item): item is ChapterSection => item !== null);
  }, [parsed.chapters, query]);

  const title = parsed.headerLines[0] || 'চিরকুমার সংঘ বাংলাদেশ';
  const subtitle = parsed.headerLines[1] || 'কেন্দ্রীয় গঠনতন্ত্র ও সাংগঠনিক নীতিমালা';
  const metaLines = parsed.headerLines.slice(2);

  return (
    <section className="py-10 lg:py-14 bg-[#FBF9F5] min-h-[80vh]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Institutional Document Masthead */}
        <header className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-10 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800">
              <ScrollText className="w-4 h-4" />
              <span>সাংগঠনিক দলিল</span>
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-stone-700 bg-stone-100 border border-stone-200 rounded-lg hover:bg-stone-200 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট / সংরক্ষণ</span>
            </button>
          </div>

          <div className="space-y-2 border-b border-stone-200 pb-5">
            <h1 className="text-2xl sm:text-4xl font-bold text-stone-900 tracking-tight">
              {title}
            </h1>
            <p className="text-base sm:text-xl font-semibold text-stone-700">{subtitle}</p>
            {metaLines.length > 0 ? (
              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-stone-600">
                {metaLines.map((line, i) => (
                  <span key={i} className="inline-flex items-center gap-2">
                    {i > 0 ? <span aria-hidden="true">·</span> : null}
                    <span>{line}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {/* Search & Quick Chapter Jump */}
          <div className="no-print space-y-4">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="গঠনতন্ত্রের অধ্যায় বা ধারা খুঁজুন (যেমন: ধারা ১০, অর্থ)..."
                className="w-full pl-10 pr-4 py-2 min-h-[42px] text-sm bg-stone-50 border border-stone-300 rounded-lg focus:bg-white focus:border-blue-700 focus:outline-none"
              />
            </div>

            {!query.trim() && parsed.chapters.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-stone-500">অধ্যায় সূচিপত্র</p>
                <div className="flex flex-wrap gap-2">
                  {parsed.chapters.map((ch) => (
                    <a
                      key={ch.id}
                      href={`#${ch.id}`}
                      className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-stone-100 hover:bg-blue-50 hover:text-blue-800 rounded-lg transition-colors"
                    >
                      {ch.title.split(':')[0]}
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </header>

        {/* Chapters & Clauses */}
        {filteredChapters.length === 0 ? (
          <div className="rounded-xl border border-stone-200 bg-white p-10 text-center space-y-2">
            <BookOpen className="w-8 h-8 text-stone-400 mx-auto" />
            <p className="text-sm font-semibold text-stone-800">
              "{query}" অনুযায়ী কোনো ধারা বা অধ্যায় পাওয়া যায়নি
            </p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              সম্পূর্ণ গঠনতন্ত্র দেখুন
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {filteredChapters.map((chapter) => (
              <article
                key={chapter.id}
                id={chapter.id}
                className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 space-y-6 scroll-mt-20"
              >
                <div className="border-b border-stone-200 pb-3">
                  <h2 className="text-lg sm:text-xl font-bold text-stone-900">{chapter.title}</h2>
                </div>

                <div className="space-y-5">
                  {chapter.clauses.map((clause, idx) => (
                    <div
                      key={idx}
                      className={idx > 0 ? 'pt-5 border-t border-stone-100 space-y-2.5' : 'space-y-2.5'}
                    >
                      {clause.heading ? (
                        <h3 className="text-base font-bold text-blue-900">{clause.heading}</h3>
                      ) : null}

                      {clause.paragraphs.map((p, pIdx) => (
                        <p key={pIdx} className="text-sm sm:text-base text-stone-700 leading-relaxed">
                          {p}
                        </p>
                      ))}

                      {clause.bullets.length > 0 ? (
                        <ul className="space-y-1.5 pl-5 list-disc text-sm sm:text-base text-stone-700 leading-relaxed">
                          {clause.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{b}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Approval & Signatory Section */}
        {!query.trim() && parsed.signatoryLines.length > 0 ? (
          <footer className="rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 space-y-5">
            <div className="border-b border-stone-200 pb-3 space-y-1">
              <h2 className="text-lg font-bold text-stone-900">অনুমোদন ও স্বাক্ষরপত্র</h2>
            </div>
            <div className="space-y-2 text-sm text-stone-700 leading-relaxed">
              {parsed.signatoryLines
                .filter((line) => !/^অনুমোদন ও স্বাক্ষর$/.test(line))
                .map((line, idx) => {
                  const isName = line.startsWith('নাম:') || line.startsWith('নামঃ');
                  const isRole = /^(সভাপতি|সাধারণ সম্পাদক|উপদেষ্টা প্রতিনিধি)/.test(line);
                  return (
                    <p
                      key={idx}
                      className={
                        isRole
                          ? 'pt-3 font-bold text-stone-900'
                          : isName
                            ? 'font-semibold text-blue-900'
                            : 'text-stone-700'
                      }
                    >
                      {line}
                    </p>
                  );
                })}
            </div>
          </footer>
        ) : null}
      </div>
    </section>
  );
}
