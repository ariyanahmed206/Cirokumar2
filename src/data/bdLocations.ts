export interface BdDistrict {
  name: string;
  upazilas: string[];
}

export interface BdDivision {
  name: string;
  districts: BdDistrict[];
}

export const BD_DIVISIONS: BdDivision[] = [
  {
    name: 'ঢাকা',
    districts: [
      {
        name: 'ঢাকা',
        upazilas: [
          'ধানমন্ডি',
          'মিরপুর',
          'মোহাম্মদপুর',
          'উত্তরা',
          'গুলশান',
          'বনানী',
          'বাড্ডা',
          'মতিঝিল',
          'পল্টন',
          'শাহবাগ',
          'রমনা',
          'তেজগাঁও',
          'যাত্রাবাড়ী',
          'ডেমরা',
          'খিলগাঁও',
          'সবুজবাগ',
          'লালবাগ',
          'কোটওয়ালী',
          'ওয়ারী',
          'পল্লবী',
          'কাফরুল',
          'হাজারীবাগ',
          'কামরাঙ্গীরচর',
          'সাভার',
          'আশুলিয়া',
          'ধামরাই',
          'কেরানীগঞ্জ',
          'দোহার',
          'নবাবগঞ্জ',
        ],
      },
      {
        name: 'গাজীপুর',
        upazilas: ['গাজীপুর সদর', 'কালিয়াকৈর', 'কালীগঞ্জ', 'কাপাসিয়া', 'শ্রীপুর', 'টঙ্গী'],
      },
      {
        name: 'নারায়ণগঞ্জ',
        upazilas: ['নারায়ণগঞ্জ সদর', 'আড়াইহাজার', 'বন্দর', 'রূপগঞ্জ', 'সোনারগাঁও'],
      },
      {
        name: 'নরসিংদী',
        upazilas: ['নরসিংদী সদর', 'বেলাবো', 'মনোহরদী', 'পলাশ', 'রায়পুরা', 'শিবপুর'],
      },
      {
        name: 'মুন্সীগঞ্জ',
        upazilas: ['মুন্সীগঞ্জ সদর', 'গজারিয়া', 'লৌহজং', 'সিরাজদিখান', 'শ্রীনগর', 'টংগীবাড়ী'],
      },
      {
        name: 'মানিকগঞ্জ',
        upazilas: ['মানিকগঞ্জ সদর', 'দৌলতপুর', 'ঘিওর', 'হরিরামপুর', 'সাটুরিয়া', 'শিবালয়', 'সিংগাইর'],
      },
      {
        name: 'টাঙ্গাইল',
        upazilas: [
          'টাঙ্গাইল সদর',
          'বাসাইল',
          'ভুঞাপুর',
          'দেলদুয়ার',
          'ধনবাড়ী',
          'ঘাটাইল',
          'গোপালপুর',
          'কালিহাতী',
          'মধুপুর',
          'মির্জাপুর',
          'নাগরপুর',
          'সখিপুর',
        ],
      },
      {
        name: 'কিশোরগঞ্জ',
        upazilas: [
          'কিশোরগঞ্জ সদর',
          'অষ্টগ্রাম',
          'বাজিতপুর',
          'ভৈরব',
          'হোসেনপুর',
          'ইটনা',
          'করিমগঞ্জ',
          'কটিয়াদী',
          'কুলিয়ারচর',
          'মিঠামইন',
          'নিকলী',
          'পাকুন্দিয়া',
          'তাড়াইল',
        ],
      },
      {
        name: 'ফরিদপুর',
        upazilas: [
          'ফরিদপুর সদর',
          'আলফাডাঙ্গা',
          'ভাঙ্গা',
          'বোয়ালমারী',
          'চরভদ্রাসন',
          'মধুখালী',
          'নগরকান্দা',
          'সদরপুর',
          'সালথা',
        ],
      },
      {
        name: 'মাদারীপুর',
        upazilas: ['মাদারীপুর সদর', 'কালকিনি', 'রাজৈর', 'শিবচর', 'ডাসার'],
      },
      {
        name: 'শরীয়তপুর',
        upazilas: ['শরীয়তপুর সদর', 'ভেদরগঞ্জ', 'ডামুড্যা', 'গোসাইরহাট', 'নড়িয়া', 'জাজিরা'],
      },
      {
        name: 'রাজবাড়ী',
        upazilas: ['রাজবাড়ী সদর', 'বালিয়াকান্দি', 'গোয়ালন্দ', 'কালুখালী', 'পাংশা'],
      },
      {
        name: 'গোপালগঞ্জ',
        upazilas: ['গোপালগঞ্জ সদর', 'কাশিয়ানী', 'কোটালীপাড়া', 'মুকসুদপুর', 'টুঙ্গিপাড়া'],
      },
    ],
  },
  {
    name: 'চট্টগ্রাম',
    districts: [
      {
        name: 'চট্টগ্রাম',
        upazilas: [
          'চট্টগ্রাম সদর',
          'পাঁচলাইশ',
          'কোতোয়ালী',
          'হালিশহর',
          'পাহাড়তলী',
          'আনোয়ারা',
          'বাঁশখালী',
          'বোয়ালখালী',
          'চন্দনাইশ',
          'ফটিকছড়ি',
          'হাটহাজারী',
          'কর্ণফুলী',
          'লোহাগাড়া',
          'মিরসরাই',
          'পটিয়া',
          'রাঙ্গুনিয়া',
          'রাউজান',
          'সন্দ্বীপ',
          'সাতকানিয়া',
          'সীতাকুণ্ড',
        ],
      },
      {
        name: 'কক্সবাজার',
        upazilas: [
          'কক্সবাজার সদর',
          'চকরিয়া',
          'ঈদগাঁও',
          'কুতুবদিয়া',
          'মহেশখালী',
          'পেকুয়া',
          'রামু',
          'টেকনাফ',
          'উখিয়া',
        ],
      },
      {
        name: 'কুমিল্লা',
        upazilas: [
          'কুমিল্লা আদর্শ সদর',
          'কুমিল্লা সদর দক্ষিণ',
          'বরুড়া',
          'ব্রাহ্মণপাড়া',
          'বুড়িচং',
          'চান্দিনা',
          'চৌদ্দগ্রাম',
          'দাউদকান্দি',
          'দেবিদ্বার',
          'হোমনা',
          'লাকসাম',
          'লালমাই',
          'মেঘনা',
          'মনোহরগঞ্জ',
          'মুরাদনগর',
          'নাঙ্গলকোট',
          'তিতাস',
        ],
      },
      {
        name: 'ব্রাহ্মণবাড়িয়া',
        upazilas: [
          'ব্রাহ্মণবাড়িয়া সদর',
          'আখাউড়া',
          'আশুগঞ্জ',
          'বাঞ্ছারামপুর',
          'বিজয়নগর',
          'কসবা',
          'নবীনগর',
          'নাসিরনগর',
          'সরাইল',
        ],
      },
      {
        name: 'চাঁদপুর',
        upazilas: [
          'চাঁদপুর সদর',
          'ফরিদগঞ্জ',
          'হাইমচর',
          'হাজীগঞ্জ',
          'কচুয়া',
          'মতলব দক্ষিণ',
          'মতলব উত্তর',
          'শাহরাস্তি',
        ],
      },
      {
        name: 'নোয়াখালী',
        upazilas: [
          'নোয়াখালী সদর',
          'বেগমগঞ্জ',
          'চাটখিল',
          'কোম্পানীগঞ্জ',
          'হাতিয়া',
          'কবিরহাট',
          'সেনবাগ',
          'সোনাইমুড়ী',
          'সুবর্ণচর',
        ],
      },
      {
        name: 'ফেনী',
        upazilas: ['ফেনী সদর', 'ছাগলনাইয়া', 'দাগনভূঞা', 'ফুলগাজী', 'পরশুরাম', 'সোনাগাজী'],
      },
      {
        name: 'লক্ষ্মীপুর',
        upazilas: ['লক্ষ্মীপুর সদর', 'কমলনগর', 'রায়পুর', 'রামগঞ্জ', 'রামগতি'],
      },
      {
        name: 'রাঙ্গামাটি',
        upazilas: [
          'রাঙ্গামাটি সদর',
          'বাঘাইছড়ি',
          'বরকল',
          'বিলাইছড়ি',
          'জুরাছড়ি',
          'কাপ্তাই',
          'কাউখালী',
          'লংগদু',
          'নানিয়ারচর',
          'রাজস্থলী',
        ],
      },
      {
        name: 'খাগড়াছড়ি',
        upazilas: [
          'খাগড়াছড়ি সদর',
          'দীঘিনালা',
          'গুইমারা',
          'লক্ষ্মীছড়ি',
          'মহালছড়ি',
          'মানিকছড়ি',
          'মাটিরাঙ্গা',
          'পানছড়ি',
          'রামগড়',
        ],
      },
      {
        name: 'বান্দরবান',
        upazilas: [
          'বান্দরবান সদর',
          'আলীকদম',
          'লামা',
          'নাইক্ষ্যংছড়ি',
          'রোয়াংছড়ি',
          'রুমা',
          'থানচি',
        ],
      },
    ],
  },
  {
    name: 'রাজশাহী',
    districts: [
      {
        name: 'রাজশাহী',
        upazilas: [
          'রাজশাহী সদর',
          'বাঘা',
          'বাগমারা',
          'চারঘাট',
          'দুর্গাপুর',
          'গোদাগাড়ী',
          'মোহনপুর',
          'পবা',
          'পুঠিয়া',
          'তানোর',
        ],
      },
      {
        name: 'বগুড়া',
        upazilas: [
          'বগুড়া সদর',
          'আদমদীঘি',
          'ধুনট',
          'দুপচাঁচিয়া',
          'গাবতলী',
          'কাহালু',
          'নন্দীগ্রাম',
          'সারিয়াকান্দি',
          'শাজাহানপুর',
          'শেরপুর',
          'শিবগঞ্জ',
          'সোনাতলা',
        ],
      },
      {
        name: 'পাবনা',
        upazilas: [
          'পাবনা সদর',
          'আটঘরিয়া',
          'বেড়া',
          'ভাঙ্গুড়া',
          'চাটমোহর',
          'ফরিদপুর',
          'ঈশ্বরদী',
          'সাঁথিয়া',
          'সুজানগর',
        ],
      },
      {
        name: 'সিরাজগঞ্জ',
        upazilas: [
          'সিরাজগঞ্জ সদর',
          'বেলকুচি',
          'চৌহালি',
          'কামারখন্দ',
          'কাজীপুর',
          'রায়গঞ্জ',
          'শাহজাদপুর',
          'তাড়াশ',
          'উল্লাপাড়া',
        ],
      },
      {
        name: 'নওগাঁ',
        upazilas: [
          'নওগাঁ সদর',
          'আত্রাই',
          'বদলগাছী',
          'ধামইরহাট',
          'মান্দা',
          'মহাদেবপুর',
          'নিয়ামতপুর',
          'পত্নীতলা',
          'পোরশা',
          'রাণীনগর',
          'সাপাহার',
        ],
      },
      {
        name: 'নাটোর',
        upazilas: ['নাটোর সদর', 'বাগাতিপাড়া', 'বড়াইগ্রাম', 'গুরুদাসপুর', 'লালপুর', 'নলডাঙ্গা', 'সিংড়া'],
      },
      {
        name: 'চাঁপাইনবাবগঞ্জ',
        upazilas: ['চাঁপাইনবাবগঞ্জ সদর', 'ভোলাহাট', 'গোমস্তাপুর', 'নাচোল', 'শিবগঞ্জ'],
      },
      {
        name: 'জয়পুরহাট',
        upazilas: ['জয়পুরহাট সদর', 'আক্কেলপুর', 'কালাই', 'ক্ষেতলাল', 'পাঁচবিবি'],
      },
    ],
  },
  {
    name: 'খুলনা',
    districts: [
      {
        name: 'খুলনা',
        upazilas: [
          'খুলনা সদর',
          'বটিয়াঘাটা',
          'দাকোপ',
          'দিঘলিয়া',
          'ডুমুরিয়া',
          'কয়রা',
          'পাইকগাছা',
          'ফুলতলা',
          'রূপসা',
          'তেরখাদা',
        ],
      },
      {
        name: 'যশোর',
        upazilas: [
          'যশোর সদর',
          'অভয়নগর',
          'বাঘারপাড়া',
          'চৌগাছা',
          'ঝিকরগাছা',
          'কেশবপুর',
          'মনিরামপুর',
          'শার্শা',
        ],
      },
      {
        name: 'সাতক্ষীরা',
        upazilas: [
          'সাতক্ষীরা সদর',
          'আশাশুনি',
          'দেবহাটা',
          'কলারোয়া',
          'কালীগঞ্জ',
          'শ্যামনগর',
          'তালা',
        ],
      },
      {
        name: 'বাগেরহাট',
        upazilas: [
          'বাগেরহাট সদর',
          'চিতলমারী',
          'ফকিরহাট',
          'কচুয়া',
          'মোল্লাহাট',
          'মোংলা',
          'মোড়েলগঞ্জ',
          'রামপাল',
          'শরণখোলা',
        ],
      },
      {
        name: 'কুষ্টিয়া',
        upazilas: ['কুষ্টিয়া সদর', 'ভেড়ামারা', 'দৌলতপুর', 'খোকসা', 'কুমারখালী', 'মিরপুর'],
      },
      {
        name: 'ঝিনাইদহ',
        upazilas: ['ঝিনাইদহ সদর', 'হরিণাকুন্ডু', 'কালীগঞ্জ', 'কোটচাঁদপুর', 'মহেশপুর', 'শৈলকুপা'],
      },
      {
        name: 'মাগুরা',
        upazilas: ['মাগুরা সদর', 'মহম্মদপুর', 'শালিখা', 'শ্রীপুর'],
      },
      {
        name: 'নড়াইল',
        upazilas: ['নড়াইল সদর', 'কালিয়া', 'লোহাগড়া'],
      },
      {
        name: 'চুয়াডাঙ্গা',
        upazilas: ['চুয়াডাঙ্গা সদর', 'আলমডাঙ্গা', 'দামুড়হুদা', 'জীবননগর'],
      },
      {
        name: 'মেহেরপুর',
        upazilas: ['মেহেরপুর সদর', 'গাংনী', 'মুজিবনগর'],
      },
    ],
  },
  {
    name: 'বরিশাল',
    districts: [
      {
        name: 'বরিশাল',
        upazilas: [
          'বরিশাল সদর',
          'আগৈলঝাড়া',
          'বাবুগঞ্জ',
          'বাকেরগঞ্জ',
          'বানারীপাড়া',
          'গৌরনদী',
          'হিজলা',
          'মেহেন্দিগঞ্জ',
          'মুলাদী',
          'উজিরপুর',
        ],
      },
      {
        name: 'পটুয়াখালী',
        upazilas: [
          'পটুয়াখালী সদর',
          'বাউফল',
          'দশমিনা',
          'দুমকি',
          'গলাচিপা',
          'কলাপাড়া',
          'মির্জাগঞ্জ',
          'রাঙ্গাবালী',
        ],
      },
      {
        name: 'ভোলা',
        upazilas: [
          'ভোলা সদর',
          'বোরহানউদ্দিন',
          'চরফ্যাশন',
          'দৌলতখান',
          'লালমোহন',
          'মনপুরা',
          'তজুমদ্দিন',
        ],
      },
      {
        name: 'পিরোজপুর',
        upazilas: [
          'পিরোজপুর সদর',
          'ভান্ডারিয়া',
          'কাউখালী',
          'মঠবাড়িয়া',
          'নাজিরপুর',
          'নেছারাবাদ',
          'ইন্দুরকানী',
        ],
      },
      {
        name: 'বরগুনা',
        upazilas: ['বরগুনা সদর', 'আমতলী', 'বামনা', 'বেতাগী', 'পাথরঘাটা', 'তালতলী'],
      },
      {
        name: 'ঝালকাঠি',
        upazilas: ['ঝালকাঠি সদর', 'কাঁঠালিয়া', 'নলছিটি', 'রাজাপুর'],
      },
    ],
  },
  {
    name: 'সিলেট',
    districts: [
      {
        name: 'সিলেট',
        upazilas: [
          'সিলেট সদর',
          'বালাগঞ্জ',
          'বিয়ানীবাজার',
          'বিশ্বনাথ',
          'কোম্পানীগঞ্জ',
          'দক্ষিণ সুরমা',
          'ফেঞ্চুগঞ্জ',
          'গোলাপগঞ্জ',
          'গোয়াইনঘাট',
          'জৈন্তাপুর',
          'কানাইঘাট',
          'ওসমানীনগর',
          'জকিগঞ্জ',
        ],
      },
      {
        name: 'মৌলভীবাজার',
        upazilas: [
          'মৌলভীবাজার সদর',
          'বড়লেখা',
          'জুড়ী',
          'কমলগঞ্জ',
          'কুলাউড়া',
          'রাজনগর',
          'শ্রীমঙ্গল',
        ],
      },
      {
        name: 'হবিগঞ্জ',
        upazilas: [
          'হবিগঞ্জ সদর',
          'আজমিরীগঞ্জ',
          'বাহুবল',
          'বানিয়াচং',
          'চুনারুঘাট',
          'লাখাই',
          'মাধবপুর',
          'নবীগঞ্জ',
          'শায়েস্তাগঞ্জ',
        ],
      },
      {
        name: 'সুনামগঞ্জ',
        upazilas: [
          'সুনামগঞ্জ সদর',
          'বিশ্বম্ভরপুর',
          'ছাতক',
          'দক্ষিণ সুনামগঞ্জ',
          'দিরাই',
          'ধর্মপাশা',
          'দোয়ারাবাজার',
          'জগন্নাথপুর',
          'জামালগঞ্জ',
          'মধ্যনগর',
          'শাল্লা',
          'তাহিরপুর',
        ],
      },
    ],
  },
  {
    name: 'রংপুর',
    districts: [
      {
        name: 'রংপুর',
        upazilas: [
          'রংপুর সদর',
          'বদরগঞ্জ',
          'গঙ্গাচড়া',
          'কাউনিয়া',
          'মিঠাপুকুর',
          'পীরগাছা',
          'পীরগঞ্জ',
          'তারাগঞ্জ',
        ],
      },
      {
        name: 'দিনাজপুর',
        upazilas: [
          'দিনাজপুর সদর',
          'বিরামপুর',
          'বীরগঞ্জ',
          'বিড়াল',
          'বোচাগঞ্জ',
          'চিরিরবন্দর',
          'ফুলবাড়ী',
          'ঘোড়াঘাট',
          'হাকিমপুর',
          'কাহারোল',
          'খানসামা',
          'নবাবগঞ্জ',
          'পার্বতীপুর',
        ],
      },
      {
        name: 'কুড়িগ্রাম',
        upazilas: [
          'কুড়িগ্রাম সদর',
          'ভুরুঙ্গামারী',
          'চর রাজিবপুর',
          'চিলমারী',
          'ফুলবাড়ী',
          'নাগেশ্বরী',
          'রাজারহাট',
          'রৌমারী',
          'উলিপুর',
        ],
      },
      {
        name: 'গাইবান্ধা',
        upazilas: [
          'গাইবান্ধা সদর',
          'ফুলছড়ি',
          'গোবিন্দগঞ্জ',
          'পলাশবাড়ী',
          'সাদুল্লাপুর',
          'সুন্দরগঞ্জ',
          'সাঘাটা',
        ],
      },
      {
        name: 'নীলফামারী',
        upazilas: ['নীলফামারী সদর', 'ডিমলা', 'ডোমার', 'জলঢাকা', 'কিশোরগঞ্জ', 'সৈয়দপুর'],
      },
      {
        name: 'লালমনিরহাট',
        upazilas: ['লালমনিরহাট সদর', 'আদিতমারী', 'হাতীবান্ধা', 'কালীগঞ্জ', 'পাটগ্রাম'],
      },
      {
        name: 'ঠাকুরগাঁও',
        upazilas: ['ঠাকুরগাঁও সদর', 'বালিয়াডাঙ্গী', 'হরিপুর', 'পীরগঞ্জ', 'রাণীশংকৈল'],
      },
      {
        name: 'পঞ্চগড়',
        upazilas: ['পঞ্চগড় সদর', 'আটোয়ারী', 'বোদা', 'দেবীগঞ্জ', 'তেঁতুলিয়া'],
      },
    ],
  },
  {
    name: 'ময়মনসিংহ',
    districts: [
      {
        name: 'ময়মনসিংহ',
        upazilas: [
          'ময়মনসিংহ সদর',
          'ভালুকা',
          'ধোবাউড়া',
          'ফুলবাড়িয়া',
          'গফরগাঁও',
          'গৌরীপুর',
          'হালুয়াঘাট',
          'ঈশ্বরগঞ্জ',
          'মুক্তাগাছা',
          'নান্দাইল',
          'ফুলপুর',
          'তারাকান্দা',
          'ত্রিশাল',
        ],
      },
      {
        name: 'জামালপুর',
        upazilas: [
          'জামালপুর সদর',
          'বকশীগঞ্জ',
          'দেওয়ানগঞ্জ',
          'ইসলামপুর',
          'মাদারগঞ্জ',
          'মেলান্দহ',
          'সরিষাবাড়ী',
        ],
      },
      {
        name: 'নেত্রকোণা',
        upazilas: [
          'নেত্রকোণা সদর',
          'আটপাড়া',
          'বারহাট্টা',
          'দুর্গাপুর',
          'খালিয়াজুরী',
          'কলমাকান্দা',
          'কেন্দুয়া',
          'মদন',
          'মোহনগঞ্জ',
          'পূর্বধলা',
        ],
      },
      {
        name: 'শেরপুর',
        upazilas: ['শেরপুর সদর', 'ঝিনাইগাতী', 'নকলা', 'নালিতাবাড়ী', 'শ্রীবরদী'],
      },
    ],
  },
];

// Normalize Bengali Unicode variants (য় vs য়, ড় vs ড়, ঢ় vs ঢ়) for reliable matching
export function normalizeBnLocationText(input: string): string {
  return (input || '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF') // য + ় -> য়
    .replace(/\u09A1\u09BC/g, '\u09DC') // ড + ় -> ড়
    .replace(/\u09A2\u09BC/g, '\u09DD') // ঢ + ় -> ঢ়
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Relaxed key for common Bengali spelling variations (ণ/ন, ঞ্জ/ন্জ, ী/ি, ূ/ু)
function locationMatchKey(input: string): string {
  return normalizeBnLocationText(input)
    .replace(/\u099E\u09CD\u099C/g, '\u09A8\u09CD\u099C') // ঞ্জ -> ন্জ
    .replace(/\u09A3/g, '\u09A8') // ণ -> ন
    .replace(/\u09C0/g, '\u09BF') // ী -> ি
    .replace(/\u09C2/g, '\u09C1'); // ূ -> ু
}

const ENGLISH_TO_BN_ALIASES: Record<string, string> = {
  dhaka: 'ঢাকা',
  gazipur: 'গাজীপুর',
  narayanganj: 'নারায়ণগঞ্জ',
  narsingdi: 'নরসিংদী',
  munshiganj: 'মুন্সীগঞ্জ',
  manikganj: 'মানিকগঞ্জ',
  tangail: 'টাঙ্গাইল',
  kishoreganj: 'কিশোরগঞ্জ',
  faridpur: 'ফরিদপুর',
  madaripur: 'মাদারীপুর',
  shariatpur: 'শরীয়তপুর',
  rajbari: 'রাজবাড়ী',
  gopalganj: 'গোপালগঞ্জ',
  chattogram: 'চট্টগ্রাম',
  chittagong: 'চট্টগ্রাম',
  coxsbazar: 'কক্সবাজার',
  "cox's bazar": 'কক্সবাজার',
  cumilla: 'কুমিল্লা',
  comilla: 'কুমিল্লা',
  brahmanbaria: 'ব্রাহ্মণবাড়িয়া',
  chandpur: 'চাঁদপুর',
  noakhali: 'নোয়াখালী',
  feni: 'ফেনী',
  lakshmipur: 'লক্ষ্মীপুর',
  rangamati: 'রাঙ্গামাটি',
  khagrachari: 'খাগড়াছড়ি',
  bandarban: 'বান্দরবান',
  rajshahi: 'রাজশাহী',
  bogura: 'বগুড়া',
  bogra: 'বগুড়া',
  pabna: 'পাবনা',
  sirajganj: 'সিরাজগঞ্জ',
  naogaon: 'নওগাঁ',
  natore: 'নাটোর',
  chapainawabganj: 'চাঁপাইনবাবগঞ্জ',
  joypurhat: 'জয়পুরহাট',
  khulna: 'খুলনা',
  jashore: 'যশোর',
  jessore: 'যশোর',
  satkhira: 'সাতক্ষীরা',
  bagerhat: 'বাগেরহাট',
  kushtia: 'কুষ্টিয়া',
  jhenaidah: 'ঝিনাইদহ',
  magura: 'মাগুরা',
  narail: 'নড়াইল',
  chuadanga: 'চুয়াডাঙ্গা',
  meherpur: 'মেহেরপুর',
  barishal: 'বরিশাল',
  barisal: 'বরিশাল',
  patuakhali: 'পটুয়াখালী',
  bhola: 'ভোলা',
  pirojpur: 'পিরোজপুর',
  barguna: 'বরগুনা',
  jhalokathi: 'ঝালকাঠি',
  sylhet: 'সিলেট',
  moulvibazar: 'মৌলভীবাজার',
  habiganj: 'হবিগঞ্জ',
  sunamganj: 'সুনামগঞ্জ',
  rangpur: 'রংপুর',
  dinajpur: 'দিনাজপুর',
  kurigram: 'কুড়িগ্রাম',
  gaibandha: 'গাইবান্ধা',
  nilphamari: 'নীলফামারী',
  lalmonirhat: 'লালমনিরহাট',
  thakurgaon: 'ঠাকুরগাঁও',
  panchagarh: 'পঞ্চগড়',
  mymensingh: 'ময়মনসিংহ',
  jamalpur: 'জামালপুর',
  netrokona: 'নেত্রকোণা',
  sherpur: 'শেরপুর',
  mirpur: 'মিরপুর',
  uttara: 'উত্তরা',
  dhanmondi: 'ধানমন্ডি',
  mohammadpur: 'মোহাম্মদপুর',
  savar: 'সাভার',
  'চটগ্রাম': 'চট্টগ্রাম',
  'ময়মনসিং': 'ময়মনসিংহ',
  'ময়মনসিং': 'ময়মনসিংহ',
  'বি-বাড়িয়া': 'ব্রাহ্মণবাড়িয়া',
  'বি বাড়িয়া': 'ব্রাহ্মণবাড়িয়া',
  'ব্রাক্ষণবাড়িয়া': 'ব্রাহ্মণবাড়িয়া',
  'চাদপুর': 'চাঁদপুর',
  'চাঁপাই': 'চাঁপাইনবাবগঞ্জ',
  'যশোহর': 'যশোর',
  'কুস্টিয়া': 'কুষ্টিয়া',
  'খাগরাছড়ি': 'খাগড়াছড়ি',
  'কক্স বাজার': 'কক্সবাজার',
  'বরিসাল': 'বরিশাল',
};

const DIVISION_LOOKUP = new Map<string, string>();
const DISTRICT_LOOKUP = new Map<string, { division: string; district: string }>();
const UPAZILA_LOOKUP = new Map<string, { division: string; district: string; upazila: string }[]>();

for (const div of BD_DIVISIONS) {
  DIVISION_LOOKUP.set(locationMatchKey(div.name), div.name);
  DIVISION_LOOKUP.set(locationMatchKey(`${div.name} বিভাগ`), div.name);
  for (const dist of div.districts) {
    DISTRICT_LOOKUP.set(locationMatchKey(dist.name), {
      division: div.name,
      district: dist.name,
    });
    DISTRICT_LOOKUP.set(locationMatchKey(`${dist.name} জেলা`), {
      division: div.name,
      district: dist.name,
    });
    for (const upz of dist.upazilas) {
      const key = locationMatchKey(upz);
      const list = UPAZILA_LOOKUP.get(key) || [];
      list.push({ division: div.name, district: dist.name, upazila: upz });
      UPAZILA_LOOKUP.set(key, list);
    }
  }
}

const SORTED_UPAZILA_KEYS = Array.from(UPAZILA_LOOKUP.keys()).sort((a, b) => b.length - a.length);

export interface ParsedLocation {
  division?: string;
  district?: string;
  upazila?: string;
  rawArea: string;
}

export function formatLocationArea(
  division?: string,
  district?: string,
  upazila?: string,
): string {
  const parts: string[] = [];
  if (upazila?.trim()) parts.push(upazila.trim());
  if (district?.trim()) parts.push(district.trim());
  const main = parts.join(', ');
  if (division?.trim()) {
    return main ? `${main} (${division.trim()} বিভাগ)` : `${division.trim()} বিভাগ`;
  }
  return main;
}

export function parseMemberLocation(area: string): ParsedLocation {
  const rawArea = (area || '').trim();
  if (!rawArea) return { rawArea: '' };

  let text = locationMatchKey(rawArea);
  for (const [alias, bn] of Object.entries(ENGLISH_TO_BN_ALIASES)) {
    if (text.includes(locationMatchKey(alias))) {
      text = `${text} ${locationMatchKey(bn)}`;
    }
  }

  let division: string | undefined;
  let district: string | undefined;
  let upazila: string | undefined;

  // First inspect explicit parenthesized division like "... (রংপুর বিভাগ)"
  const parenMatch = rawArea.match(/\(([^)]+)\)/);
  if (parenMatch) {
    const inside = locationMatchKey(parenMatch[1]).replace(/বিভাগ$/, '').trim();
    if (DIVISION_LOOKUP.has(inside)) {
      division = DIVISION_LOOKUP.get(inside);
    }
  }

  // Split tokens by comma, slash, dash, or middle dot
  const cleanedWithoutParen = rawArea.replace(/\([^)]*\)/g, ' ');
  const tokens = cleanedWithoutParen
    .split(/[,/|·–—-]+/)
    .map((t) => locationMatchKey(t))
    .filter(Boolean);

  // Also add mapped aliases tokens
  for (const tok of [...tokens]) {
    if (ENGLISH_TO_BN_ALIASES[tok]) {
      tokens.push(locationMatchKey(ENGLISH_TO_BN_ALIASES[tok]));
    }
  }

  // Match districts from tokens (prefer specific district tokens)
  for (const tok of tokens) {
    const cleanTok = tok.replace(/\s*(জেলা|বিভাগ|উপজেলা|থানা)$/g, '').trim();
    if (!district && DISTRICT_LOOKUP.has(cleanTok)) {
      const hit = DISTRICT_LOOKUP.get(cleanTok)!;
      district = hit.district;
      if (!division) division = hit.division;
    }
    if (!division && DIVISION_LOOKUP.has(cleanTok)) {
      division = DIVISION_LOOKUP.get(cleanTok);
    }
  }

  // Match upazila (context-aware if district or division already known)
  for (const tok of tokens) {
    const cleanTok = tok.replace(/\s*(উপজেলা|থানা|পৌরসভা|সদর)$/g, '').trim();
    const candidates = UPAZILA_LOOKUP.get(tok) || UPAZILA_LOOKUP.get(cleanTok);
    if (candidates && candidates.length > 0) {
      const exactMatch =
        candidates.find((c) => district && c.district === district) ||
        candidates.find((c) => division && c.division === division) ||
        candidates[0];
      if (!upazila) {
        upazila = exactMatch.upazila;
        if (!district) district = exactMatch.district;
        if (!division) division = exactMatch.division;
      }
    }
  }

  // Substring fallback for single-phrase entries like "রংপুর" or "গঙ্গাচড়া রংপুর"
  if (!district) {
    for (const [key, hit] of DISTRICT_LOOKUP.entries()) {
      if (text.includes(key)) {
        district = hit.district;
        if (!division) division = hit.division;
        break;
      }
    }
  }

  if (!division) {
    for (const [key, divName] of DIVISION_LOOKUP.entries()) {
      if (text.includes(key)) {
        division = divName;
        break;
      }
    }
  }

  // Upazila substring fallback when only upazila/neighborhood like "মিরপুর ১০" or "উত্তরা সেক্টর ৭" is given
  if (!division) {
    for (const key of SORTED_UPAZILA_KEYS) {
      if (key.length >= 3 && text.includes(key)) {
        const candidates = UPAZILA_LOOKUP.get(key);
        if (candidates && candidates.length > 0) {
          const hit = candidates[0];
          upazila = upazila || hit.upazila;
          district = district || hit.district;
          division = hit.division;
          break;
        }
      }
    }
  }

  if (!upazila && district) {
    const divObj = BD_DIVISIONS.find((d) => d.name === division);
    const distObj = divObj?.districts.find((d) => d.name === district);
    if (distObj) {
      for (const upz of distObj.upazilas) {
        const key = locationMatchKey(upz);
        if (text.includes(key)) {
          upazila = upz;
          break;
        }
      }
    }
  }

  return { division, district, upazila, rawArea };
}

export function getDistrictsForDivision(divisionName?: string): BdDistrict[] {
  if (!divisionName) return [];
  const norm = normalizeBnLocationText(divisionName);
  const found = BD_DIVISIONS.find((d) => normalizeBnLocationText(d.name) === norm);
  return found ? found.districts : [];
}

export function getUpazilasForDistrict(divisionName?: string, districtName?: string): string[] {
  if (!districtName) return [];
  const normDist = normalizeBnLocationText(districtName);
  const pool = divisionName
    ? getDistrictsForDivision(divisionName)
    : BD_DIVISIONS.flatMap((d) => d.districts);
  const found = pool.find((d) => normalizeBnLocationText(d.name) === normDist);
  return found ? found.upazilas : [];
}
