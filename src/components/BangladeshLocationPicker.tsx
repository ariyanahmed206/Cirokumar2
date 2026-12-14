import { useEffect, useState } from 'react';
import {
  BD_DIVISIONS,
  formatLocationArea,
  getDistrictsForDivision,
  getUpazilasForDistrict,
  parseMemberLocation,
} from '../data/bdLocations';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';

interface BangladeshLocationPickerProps {
  value: string;
  onChange: (nextArea: string) => void;
  required?: boolean;
  label?: string;
  compact?: boolean;
}

export function BangladeshLocationPicker({
  value,
  onChange,
  required = false,
  label = 'এলাকা / ঠিকানা (বিভাগ, জেলা ও উপজেলা)',
  compact = false,
}: BangladeshLocationPickerProps) {
  const initialParsed = parseMemberLocation(value);
  const [division, setDivision] = useState(initialParsed.division || '');
  const [district, setDistrict] = useState(initialParsed.district || '');
  const [upazila, setUpazila] = useState(initialParsed.upazila || '');

  // Sync if value changes externally or user types a recognizable division/district/upazila
  useEffect(() => {
    const parsed = parseMemberLocation(value);
    if (parsed.division || parsed.district || parsed.upazila) {
      setDivision(parsed.division || '');
      setDistrict(parsed.district || '');
      setUpazila(parsed.upazila || '');
    } else if (!value.trim()) {
      setDivision('');
      setDistrict('');
      setUpazila('');
    }
  }, [value]);

  const districts = getDistrictsForDivision(division);
  const upazilas = getUpazilasForDistrict(division, district);

  const handleDivisionChange = (nextDiv: string) => {
    setDivision(nextDiv);
    setDistrict('');
    setUpazila('');
    if (nextDiv) {
      onChange(formatLocationArea(nextDiv, '', ''));
    } else {
      onChange('');
    }
  };

  const handleDistrictChange = (nextDist: string) => {
    setDistrict(nextDist);
    setUpazila('');
    onChange(formatLocationArea(division, nextDist, ''));
  };

  const handleUpazilaChange = (nextUpz: string) => {
    setUpazila(nextUpz);
    onChange(formatLocationArea(division, district, nextUpz));
  };

  const handleAreaBlur = () => {
    if (hasEnglishLetters(value)) {
      const converted = translateEnglishToBengali(value, 'location').trim();
      if (converted && converted !== value) {
        onChange(converted);
      }
    }
  };

  const previewBn = hasEnglishLetters(value)
    ? translateEnglishToBengali(value, 'location')
    : '';

  const selectCls = compact
    ? 'w-full px-3 py-2 min-h-[38px] text-xs bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none'
    : 'w-full px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none';

  return (
    <div className="space-y-2.5">
      <label className="block text-sm font-medium text-slate-800">
        {label} {required ? '*' : ''}
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <select
            aria-label="বিভাগ নির্বাচন করুন"
            value={division}
            onChange={(e) => handleDivisionChange(e.target.value)}
            className={selectCls}
          >
            <option value="">বিভাগ নির্বাচন</option>
            {BD_DIVISIONS.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name} বিভাগ
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            aria-label="জেলা নির্বাচন করুন"
            value={district}
            disabled={!division}
            onChange={(e) => handleDistrictChange(e.target.value)}
            className={`${selectCls} disabled:bg-slate-100 disabled:text-slate-400`}
          >
            <option value="">জেলা নির্বাচন</option>
            {districts.map((dist) => (
              <option key={dist.name} value={dist.name}>
                {dist.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <select
            aria-label="উপজেলা / থানা নির্বাচন করুন"
            value={upazila}
            disabled={!district || upazilas.length === 0}
            onChange={(e) => handleUpazilaChange(e.target.value)}
            className={`${selectCls} disabled:bg-slate-100 disabled:text-slate-400`}
          >
            <option value="">উপজেলা / থানা</option>
            {upazilas.map((upz) => (
              <option key={upz} value={upz}>
                {upz}
              </option>
            ))}
          </select>
        </div>
      </div>

      <input
        type="text"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={handleAreaBlur}
        placeholder="অথবা সরাসরি জেলা, উপজেলা বা ঠিকানা লিখুন (যেমন: সিরাজগঞ্জ সদর, সিরাজগঞ্জ)"
        className={
          compact
            ? 'w-full px-3 py-2 min-h-[38px] text-xs bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-blue-700 focus:outline-none'
            : 'w-full px-3.5 py-2 min-h-[42px] text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:border-blue-700 focus:outline-none'
        }
      />

      {previewBn ? (
        <div className="flex items-center justify-between gap-2 text-xs text-blue-700 bg-blue-50/70 border border-blue-200/80 rounded-lg px-3 py-1.5">
          <span className="truncate">বাংলা রূপান্তর: {previewBn}</span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange(previewBn);
            }}
            className="font-semibold underline shrink-0 cursor-pointer"
          >
            বাংলা করুন
          </button>
        </div>
      ) : null}
    </div>
  );
}
