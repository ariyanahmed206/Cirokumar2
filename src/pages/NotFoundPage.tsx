import { ArrowLeft } from 'lucide-react';

interface NotFoundPageProps {
  navigate: (path: string) => void;
}

export function NotFoundPage({ navigate }: NotFoundPageProps) {
  return (
    <section className="py-24">
      <div className="max-w-lg mx-auto px-4 text-center space-y-5">
        <p className="text-5xl font-bold text-slate-300 tabular-nums">৪০৪</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">পৃষ্ঠা পাওয়া যায়নি</h1>
        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
          দুঃখিত, আপনি যে পৃষ্ঠাটি খুঁজছেন তা বিদ্যমান নেই। এটি সরানো বা মুছে ফেলা হতে পারে।
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>হোমে ফিরুন</span>
        </button>
      </div>
    </section>
  );
}
