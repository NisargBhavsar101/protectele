// Central company configuration — update business details here.
export const company = {
  name: 'Protect Electricals',
  tagline: 'Electrical & Industrial Automation Products Since 1992',
  establishedYear: 1992,
  location: 'Ahmedabad, Gujarat, India',

  phones: ['+91 9874563210', '+91 1234156847'],
  primaryPhoneRaw: '+919874563210',
  whatsappRaw: '919874563210',

  // Email not yet supplied — update here when available.
  email: 'Coming Soon',

  address: {
    line1: 'Shop No 8, 1st Floor, Chambers, Janivado',
    line2: 'Opp. HDFC Bank, Gandhi Road',
    city: 'Ahmedabad',
    state: 'Gujarat',
    pincode: '380001',
    full: 'Shop No 8, 1st Floor, Chambers, Janivado, Opp. HDFC Bank, Gandhi Road, Ahmedabad, Gujarat 380001',
  },

  hours: '11:00 AM – 08:00 PM',
  days: 'Monday – Saturday',

  // Authorized dealer brands
  dealers: ['Jai Balaji', 'Dolphin Automation'],

  // Google Maps embed (configurable). Uses place query for Ahmedabad Gandhi Road.
  mapEmbedUrl:
    'https://www.google.com/maps?q=Gandhi+Road+Ahmedabad+Gujarat+380001&output=embed',
  mapsDirectionsUrl:
    'https://www.google.com/maps/dir/?api=1&destination=Gandhi+Road+Ahmedabad+Gujarat+380001',
} as const;

export const nav = [
  { label: 'Home', href: '#home' },
  { label: 'Products', href: '#products' },
  { label: 'About Us', href: '#about' },
  { label: 'Why Protect Electricals', href: '#why' },
  { label: 'Enquiry', href: '#enquiry' },
  { label: 'Contact', href: '#contact' },
] as const;
