// FriendForHire's own line icons (drawn for this site, 24×24, 1.8 px strokes).
// icon('coffee') returns inline SVG that takes the text colour.
const P = {
  // activities
  coffee: 'M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 11h2a2 2 0 0 1 0 4h-2M8 3.5v2.5M12 3.5v2.5',
  movie: 'M3 9h18v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 9l1.6-4.2a1 1 0 0 1 1.2-.6l14.4 3.9M8.5 5.2 7 9M13.5 6.6 12 9',
  dinner: 'M7 3v7M5 3v4a2 2 0 0 0 4 0V3M7 10v11M17 21V3c-2.5 1.5-3.5 4.5-3.5 8h3.5',
  bubbletea: 'M6.5 8h11l-1.6 12a1 1 0 0 1-1 .9H9.1a1 1 0 0 1-1-.9zM5.5 8h13M13 8l2.5-5.5M10 16h.01M13 17.5h.01M11 13.5h.01',
  shopping: 'M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9zM9 8V6.5a3 3 0 0 1 6 0V8',
  food: 'M3 12h18a9 9 0 0 1-18 0zM8 8c0-1.7 1.8-1.8 1.8-3.5M12.5 8c0-1.7 1.8-1.8 1.8-3.5',
  pin: 'M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  map: 'M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  star: 'M12 3.5l2.4 5.3 5.6.6-4.2 3.8 1.2 5.6L12 16l-5 2.8 1.2-5.6L4 9.4l5.6-.6z',
  briefcase: 'M3.5 8h17v11h-17zM9 8V5.5h6V8M3.5 13h17',
  video: 'M3 6.5h12.5v11H3zM15.5 10.5 21 7v10l-5.5-3.5',
  camera: 'M4 8h3l1.8-2.8h6.4L17 8h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  dumbbell: 'M6.5 7.5v9M17.5 7.5v9M3.5 10v4M20.5 10v4M6.5 12h11',
  cricket: 'M13.5 3.5l7 7-9.2 9.2-3.2-3.2-.2-3.6zM8.1 16.5 4 20.6M5.5 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  mountain: 'M2.5 20 9.5 8l4 6.5 2.8-4 5.2 9.5zM8 10.6l1.5 1.4 1.6-1.3',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  gamepad: 'M7 9h10a4 4 0 0 1 3.9 4.9l-.8 3.2a1.8 1.8 0 0 1-3.2.6L15 15.5H9l-1.9 2.2a1.8 1.8 0 0 1-3.2-.6l-.8-3.2A4 4 0 0 1 7 9zM8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01',
  dice: 'M6 4.5h12a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V6A1.5 1.5 0 0 1 6 4.5zM8.8 8.8h.01M15.2 15.2h.01M12 12h.01M15.2 8.8h.01M8.8 15.2h.01',
  laptop: 'M5 5.5h14v10H5zM2.5 18.5h19',
  book: 'M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z',
  chat2: 'M3.5 4.5h11v8H9l-3 3v-3H3.5zM14.5 8.5h6v8h-2v3l-3-3h-4.5v-2',
  home: 'M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4z',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z',
  // interface
  arrow: 'M5 12h14M13 6l6 6-6 6',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6 6 18',
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6zM8.8 12l2.2 2.2 4.2-4.4',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13zM12 15v2.5',
  message: 'M4 5h16v11H9l-5 4z',
  calendar: 'M4.5 6h15v14h-15zM4.5 10h15M8.5 3.5v4M15.5 3.5v4',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  plane: 'M21 4 10.5 14.5M21 4l-6.5 17-4-6.5L4 10.5z',
};

const ACTIVITY = {
  'Coffee & chats': 'coffee', 'Movie buddy': 'movie', 'Dinner / lunch companion': 'dinner', 'Cafe hopping': 'bubbletea',
  'Shopping buddy': 'shopping', 'Foodie trail': 'food', 'Bengaluru city tour': 'pin', 'Local guide for visitors': 'compass',
  'City walk & sightseeing': 'map', 'Concert / event plus-one': 'mic', 'Wedding / party plus-one (platonic)': 'star',
  'Office party / networking plus-one': 'briefcase', 'Reels / YouTube co-star': 'video', 'Photography walk': 'camera',
  'Gym / run buddy': 'dumbbell', 'Sports match buddy': 'cricket', 'Trekking / day trip': 'mountain', 'Weekend day-out buddy': 'sun',
  Gaming: 'gamepad', 'Board games': 'dice', 'Study / co-working buddy': 'laptop', 'Book club': 'book',
  'Language practice': 'chat2', 'Help settling into Bengaluru': 'home', 'Just listen & talk': 'heart',
};

export function icon(name, cls = 'ic') {
  const d = P[name] || P.sparkle;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

export const activityIcon = (activity, cls) => icon(ACTIVITY[activity] || 'sparkle', cls);
