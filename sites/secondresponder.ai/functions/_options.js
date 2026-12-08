// Allow-listed answers for the volunteer and partner sign-up forms.
// The forms in volunteer.html and partner.html must offer exactly these values;
// `node tools/check-forms.mjs` checks that they do. Anything else a browser sends is dropped.
// India first: Indian states, languages, registrations and contact norms, with room for Canada and the US.

export const COUNTRIES = ["India", "Canada", "United States", "Nepal", "Somewhere else"];

// 28 states and 8 union territories.
export const INDIA_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal",
];

export const LANGUAGES = [
  "English", "Hindi", "Urdu", "Kashmiri", "Dogri", "Punjabi", "Bengali", "Assamese", "Odia", "Marathi",
  "Gujarati", "Tamil", "Telugu", "Kannada", "Malayalam", "Nepali", "Indian Sign Language",
];

export const VOLUNTEER = {
  skills: {
    "Field and rescue": ["Search and rescue", "Boat or water rescue", "Relief distribution on the ground", "Driving"],
    "Health and care": ["First aid", "Doctor, nurse or paramedic", "Counselling and mental health", "Care for children, elderly or disabled people"],
    "Relief operations": ["Collection centre or warehouse", "Packing and sorting supplies", "Community kitchen and cooking", "Logistics coordination"],
    "Information and tech": ["Helpline and call handling", "Verifying requests for help", "Data, maps or tech", "Social media and communications", "Translation"],
    "Rebuilding": ["Engineering or damage assessment", "Construction, electrical or plumbing", "Paperwork, claims and legal help", "Fundraising"],
  },
  certifications: [
    "First aid or CPR certificate", "Aapda Mitra (NDMA)", "Civil Defence", "Home Guards", "NSS, NCC or MY Bharat",
    "Red Cross (IRCS) trained", "Registered doctor, nurse or paramedic", "Swiftwater or flood rescue",
    "Psychological first aid", "Amateur (ham) radio licence", "Heavy vehicle driving licence", "Ex-armed forces or police",
  ],
  resources: [
    "Car or SUV", "Two-wheeler", "Truck or tempo", "Boat", "A spare room", "Storage space", "Generator or power backup",
    "Drone", "Satellite phone or ham radio",
  ],
  availability: ["Within hours, any time", "Within a day or two", "Evenings and weekends", "Only for planned shifts"],
  travel: ["My neighbourhood", "Anywhere in my district", "Anywhere in my state", "Anywhere in the country", "Remote only, I can't travel"],
  duration: ["A few hours at a time", "A full day", "Up to a week", "Two weeks or more"],
};

export const PARTNER = {
  org_type: [
    "Company or CSR foundation", "Registered NGO (Trust, Society or Section 8)", "Government department or agency",
    "District administration or disaster management authority", "Panchayat or municipal body",
    "Community, RWA or faith group", "Hospital or health provider", "School, college or university",
    "Volunteer collective (not registered)",
  ],
  reg_type: [
    "Public charitable trust", "Registered society", "Section 8 company", "Company (CIN)", "Government body",
    "Not registered yet", "Registered outside India",
  ],
  registrations: ["12A", "80G", "FCRA", "CSR-1 (MCA)"],
  // Modelled on what moved in the 2014 Kashmir floods (JKFloodRelief.org): airlines carried relief,
  // pharma companies gave medicines, FMCG firms gave sanitary pads, NGOs like Goonj distributed,
  // and collection centres ran in Delhi, Mumbai, Bengaluru and Chennai. Grouped by Sphere sector.
  offers: {
    "Rescue and evacuation": ["Rescue teams and boats", "Evacuation transport"],
    "Food and water": ["Drinking water and purification", "Dry rations", "Cooked meals and community kitchens", "Baby food and formula"],
    "Hygiene, clothing and shelter": ["Hygiene kits and sanitary pads", "Clothing, blankets and bedding", "Tents and tarpaulins", "Rooms in hotels, hostels or homes", "Space for relief camps"],
    "Health": ["Medicines and medical supplies", "Doctors, nurses and medical camps", "Ambulances", "Mental health support"],
    "Logistics": ["Trucks and road freight", "Air cargo or free baggage", "Collection centres in cities", "Warehousing"],
    "Connectivity and power": ["Free calls, SMS or data", "Phone charging and power banks", "Generators and solar power"],
    "People and expertise": ["Trained volunteers or staff", "Data, maps or tech", "Engineering and damage assessment", "Legal and documentation help"],
    "Recovery": ["Rebuilding materials", "Livelihood support", "School supplies", "Funding"],
  },
  phases: ["Rescue (first 72 hours)", "Relief (first weeks)", "Rehabilitation (months after)"],
  hazards: ["Floods", "Cyclones", "Earthquakes", "Landslides and cloudbursts", "Heatwaves and drought", "Fires and wildfires", "Disease outbreaks", "Any disaster"],
  lead_time: ["Within 6 hours", "Within 24 hours", "Within 2 to 3 days", "A week or more"],
};

export const flat = (groups) => Object.values(groups).flat();
