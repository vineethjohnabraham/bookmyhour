// Starting list of areas people can pick without any map service: Indian cities by state, and
// well-known localities of the big cities. Members add anything missing; admins tidy the list.
// Format: state → { city: [localities] }
export const AREA_SEED = {
  Karnataka: {
    Bengaluru: [
      'Banashankari', 'Banaswadi', 'Basavanagudi', 'Bellandur', 'Bannerghatta Road', 'BTM Layout', 'Brookefield', 'CV Raman Nagar',
      'Domlur', 'Electronic City', 'Frazer Town', 'HBR Layout', 'Hebbal', 'Hennur', 'Horamavu', 'HSR Layout', 'Indiranagar',
      'JP Nagar', 'Jakkur', 'Jayanagar', 'Kadugodi', 'Kalyan Nagar', 'Kammanahalli', 'Koramangala', 'KR Puram', 'Kengeri',
      'Mahadevapura', 'Malleshwaram', 'Marathahalli', 'Nagarbhavi', 'Rajajinagar', 'RT Nagar', 'Sadashivanagar', 'Sahakar Nagar',
      'Sarjapur Road', 'Thanisandra', 'Ulsoor', 'Varthur', 'Vijayanagar', 'Whitefield', 'Yelahanka', 'Yeshwanthpur',
      'Hosur Road', 'Old Airport Road', 'Bommanahalli', 'Devanahalli', 'Kanakapura Road', 'Begur', 'Hoodi', 'Panathur',
    ],
    Mysuru: ['Gokulam', 'Kuvempunagar', 'Vijayanagar', 'Saraswathipuram', 'Hebbal'],
    Mangaluru: ['Kadri', 'Bejai', 'Kankanady', 'Surathkal'],
    Hubballi: [], Belagavi: [], Udupi: ['Manipal'],
  },
  Maharashtra: {
    Mumbai: [
      'Andheri East', 'Andheri West', 'Bandra East', 'Bandra West', 'Borivali', 'Chembur', 'Colaba', 'Dadar', 'Ghatkopar',
      'Goregaon', 'Juhu', 'Kandivali', 'Khar', 'Kurla', 'Lower Parel', 'Malad', 'Mulund', 'Powai', 'Santacruz', 'Sion',
      'Vile Parle', 'Worli', 'Bhandup', 'Vikhroli', 'Matunga', 'Byculla', 'Dahisar', 'Jogeshwari', 'Wadala', 'Mahim',
    ],
    'Navi Mumbai': ['Vashi', 'Nerul', 'Kharghar', 'Belapur', 'Airoli', 'Ghansoli', 'Sanpada', 'Panvel'],
    Thane: ['Ghodbunder Road', 'Majiwada', 'Vasant Vihar', 'Kolshet', 'Hiranandani Estate'],
    Pune: [
      'Aundh', 'Baner', 'Balewadi', 'Bavdhan', 'Hadapsar', 'Hinjewadi', 'Kalyani Nagar', 'Kharadi', 'Koregaon Park', 'Kothrud',
      'Magarpatta', 'Pimple Saudagar', 'Pimpri-Chinchwad', 'Viman Nagar', 'Wakad', 'Wagholi', 'Undri', 'Kondhwa', 'Shivaji Nagar',
      'Deccan', 'Camp', 'Sinhagad Road', 'Pashan', 'NIBM Road',
    ],
    Nagpur: ['Dharampeth', 'Sitabuldi', 'Manish Nagar'], Nashik: [], Aurangabad: [], Kolhapur: [],
  },
  Delhi: {
    Delhi: [
      'Connaught Place', 'Dwarka', 'Greater Kailash', 'Hauz Khas', 'Janakpuri', 'Karol Bagh', 'Lajpat Nagar', 'Malviya Nagar',
      'Mayur Vihar', 'Model Town', 'Pitampura', 'Preet Vihar', 'Punjabi Bagh', 'Rajouri Garden', 'Rohini', 'Saket', 'Vasant Kunj',
      'Vasant Vihar', 'Defence Colony', 'Green Park', 'Kalkaji', 'Chanakyapuri', 'Patel Nagar', 'Shahdara', 'Laxmi Nagar',
      'Paschim Vihar', 'Sarita Vihar', 'Safdarjung Enclave', 'Mehrauli', 'Chhatarpur',
    ],
  },
  Haryana: {
    Gurugram: ['DLF Phase 1', 'DLF Phase 2', 'DLF Phase 3', 'DLF Phase 4', 'DLF Phase 5', 'Golf Course Road', 'Sohna Road', 'Sushant Lok',
      'South City', 'Palam Vihar', 'Nirvana Country', 'Sector 56', 'MG Road', 'Golf Course Extension Road', 'New Gurgaon'],
    Faridabad: [], Panchkula: [],
  },
  'Uttar Pradesh': {
    Noida: ['Sector 18', 'Sector 50', 'Sector 62', 'Sector 75', 'Sector 76', 'Sector 78', 'Sector 137', 'Sector 150', 'Noida Extension'],
    'Greater Noida': ['Pari Chowk', 'Alpha 1', 'Gaur City'], Ghaziabad: ['Indirapuram', 'Vaishali', 'Raj Nagar Extension', 'Crossings Republik'],
    Lucknow: ['Gomti Nagar', 'Hazratganj', 'Aliganj', 'Indira Nagar', 'Mahanagar'], Kanpur: [], Varanasi: [], Agra: [],
  },
  Telangana: {
    Hyderabad: [
      'Banjara Hills', 'Begumpet', 'Gachibowli', 'HITEC City', 'Jubilee Hills', 'Kondapur', 'Kukatpally', 'Madhapur', 'Manikonda',
      'Miyapur', 'Nallagandla', 'Narsingi', 'Kokapet', 'Secunderabad', 'Somajiguda', 'Tarnaka', 'Uppal', 'Ameerpet', 'Himayatnagar',
      'Attapur', 'Dilsukhnagar', 'Kompally', 'LB Nagar', 'Financial District', 'Tellapur', 'Bachupally',
    ],
    Warangal: [],
  },
  'Tamil Nadu': {
    Chennai: [
      'Adyar', 'Anna Nagar', 'Besant Nagar', 'Mylapore', 'Nungambakkam', 'T Nagar', 'Velachery', 'OMR', 'ECR', 'Porur',
      'Tambaram', 'Perungudi', 'Sholinganallur', 'Thoraipakkam', 'Kilpauk', 'Alwarpet', 'Guindy', 'Chromepet', 'Medavakkam', 'Pallikaranai',
    ],
    Coimbatore: ['RS Puram', 'Saibaba Colony', 'Peelamedu', 'Saravanampatti'], Madurai: [], Tiruchirappalli: [], Salem: [],
  },
  Kerala: {
    Kochi: ['Edappally', 'Kakkanad', 'Kadavanthra', 'Panampilly Nagar', 'Fort Kochi', 'Vyttila', 'Kaloor', 'Aluva', 'Thrippunithura', 'Marine Drive'],
    Thiruvananthapuram: ['Kowdiar', 'Pattom', 'Technopark', 'Kazhakootam', 'Vazhuthacaud'],
    Kozhikode: [], Thrissur: [], Kottayam: [], Kollam: [], Kannur: [],
  },
  'West Bengal': {
    Kolkata: ['Ballygunge', 'Behala', 'Garia', 'Jadavpur', 'New Town', 'Park Street', 'Salt Lake', 'Tollygunge', 'Alipore', 'Dum Dum', 'Rajarhat', 'Gariahat'],
    Howrah: [], Siliguri: [], Durgapur: [],
  },
  Gujarat: {
    Ahmedabad: ['Bodakdev', 'Bopal', 'Gota', 'Maninagar', 'Navrangpura', 'Prahlad Nagar', 'Satellite', 'SG Highway', 'Thaltej', 'Vastrapur', 'Chandkheda'],
    Gandhinagar: [], Surat: ['Adajan', 'Vesu', 'Pal', 'Athwa'], Vadodara: ['Alkapuri', 'Gotri', 'Akota'], Rajkot: [],
  },
  Rajasthan: {
    Jaipur: ['C-Scheme', 'Malviya Nagar', 'Mansarovar', 'Vaishali Nagar', 'Jagatpura', 'Raja Park'], Jodhpur: [], Udaipur: [], Kota: [], Ajmer: [],
  },
  'Madhya Pradesh': { Indore: ['Vijay Nagar', 'Palasia', 'Rau', 'Nipania'], Bhopal: ['Arera Colony', 'MP Nagar', 'Kolar Road'], Gwalior: [], Jabalpur: [] },
  Punjab: { Ludhiana: [], Amritsar: [], Jalandhar: [], Mohali: [] },
  Chandigarh: { Chandigarh: ['Sector 17', 'Sector 22', 'Sector 35', 'Manimajra'] },
  Goa: { Goa: ['Panaji', 'Margao', 'Mapusa', 'Vasco da Gama', 'Porvorim', 'Calangute', 'Candolim', 'Assagao'] },
  'Andhra Pradesh': { Visakhapatnam: ['MVP Colony', 'Gajuwaka', 'Madhurawada'], Vijayawada: [], Guntur: [], Tirupati: [] },
  Odisha: { Bhubaneswar: ['Patia', 'Saheed Nagar', 'Jaydev Vihar'], Cuttack: [] },
  Bihar: { Patna: ['Boring Road', 'Kankarbagh', 'Rajendra Nagar'] },
  Jharkhand: { Ranchi: [], Jamshedpur: [] },
  Assam: { Guwahati: ['Dispur', 'Beltola', 'Zoo Road'] },
  Uttarakhand: { Dehradun: ['Rajpur Road', 'Vasant Vihar'], Rishikesh: [], Haridwar: [] },
  'Himachal Pradesh': { Shimla: [], Dharamshala: [] },
  'Jammu and Kashmir': { Jammu: [], Srinagar: [] },
  Chhattisgarh: { Raipur: [] },
  Puducherry: { Puducherry: ['White Town', 'Auroville'] },
};

/** Indian states and union territories, for adding a city that isn't listed. */
export const STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
];
