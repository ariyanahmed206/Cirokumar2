import { Calendar, Check, Clock, MapPin, Users } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';

export function EventsPage() {
  const { state, toggleEventRsvp, showToast } = useStore();

  const handleRsvp = (id: string, title: string, alreadyGoing: boolean) => {
    toggleEventRsvp(id);
    showToast(
      alreadyGoing
        ? `“${title}” থেকে অংশগ্রহণ বাতিল করা হয়েছে`
        : `“${title}”-এ আপনার অংশগ্রহণ নিশ্চিত হয়েছে!`,
      alreadyGoing ? 'info' : 'success',
    );
  };

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="pb-6 border-b border-slate-200 space-y-1.5">
          <p className="text-xs font-medium text-blue-700 tabular-nums">
            মোট ইভেন্ট: {toBnDigits(state.events.length)} টি
          </p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">আসন্ন ইভেন্ট ও সভা</h1>
          <p className="text-sm text-slate-600">
            মাসিক সভা, চা আড্ডা, বার্ষিক ভ্রমণ ও বিশেষ অনুষ্ঠানসমূহের সময়সূচি।
          </p>
        </div>

        {state.events.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            এখনও কোনো ইভেন্ট নির্ধারিত হয়নি
          </div>
        ) : (
          <div className="space-y-6">
            {state.events.map((evt, index) => {
              const going = state.rsvpEventIds.includes(evt.id);
              const fallbackImg = index % 2 === 1 ? ASSETS.eventTour : ASSETS.eventMeet;
              return (
                <article
                  key={evt.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
                >
                  <div className="lg:col-span-5 aspect-[16/10] lg:aspect-auto bg-slate-100">
                    <ResilientImage
                      src={evt.imageUrl || fallbackImg}
                      alt={evt.title}
                      fallbackLabel={evt.title}
                      className="w-full h-full object-cover min-h-[220px]"
                    />
                  </div>
                  <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
                    <div className="space-y-3">
                      <h2 className="text-2xl font-bold text-slate-900">{evt.title}</h2>
                      <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                        {evt.description}
                      </p>

                      <dl className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-blue-700 shrink-0" />
                          <span className="tabular-nums">
                            <strong className="font-medium text-slate-900">তারিখ:</strong>{' '}
                            {formatBnDate(evt.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>
                            <strong className="font-medium text-slate-900">সময়:</strong> {evt.time}
                          </span>
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>
                            <strong className="font-medium text-slate-900">স্থান:</strong>{' '}
                            {evt.location}
                          </span>
                        </div>
                      </dl>
                    </div>

                    <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                      <div className="inline-flex items-center gap-1.5 text-sm text-slate-600 tabular-nums">
                        <Users className="w-4 h-4 text-slate-400" />
                        <span>{toBnDigits(evt.rsvpCount)} জন অংশগ্রহণে আগ্রহী</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRsvp(evt.id, evt.title, going)}
                        className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          going
                            ? 'bg-slate-900 text-white hover:bg-slate-800'
                            : 'bg-blue-700 text-white hover:bg-blue-800'
                        }`}
                      >
                        {going ? (
                          <>
                            <Check className="w-4 h-4" />
                            <span>অংশগ্রহণ নিশ্চিত হয়েছে</span>
                          </>
                        ) : (
                          <span>অংশগ্রহণ নিশ্চিত করুন</span>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
