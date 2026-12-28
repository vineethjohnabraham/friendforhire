// 50 sample members (25 boys, 25 girls) so Browse looks alive before real people join.
// They have no photos, can't log in, never get emails, and are labelled "Sample" on the site.
// Admins add or remove them on the admin page.
import { ACTIVITIES, LOCALITIES } from './validate.js';

const BOYS = ['Aarav Sharma', 'Rohan Gupta', 'Kabir Rao', 'Ishaan Verma', 'Aditya Kulkarni', 'Arjun Nair', 'Vihaan Reddy', 'Siddharth Iyer',
  'Karthik Menon', 'Rahul Shetty', 'Nikhil Joshi', 'Pranav Hegde', 'Varun Pillai', 'Aniket Desai', 'Harsh Agarwal', 'Rishi Bhat',
  'Dev Malhotra', 'Yash Patil', 'Akash Gowda', 'Manav Kapoor', 'Tejas Rao', 'Sahil Khan', 'Kunal Mehta', 'Abhishek Naidu', 'Neel Fernandes'];
const GIRLS = ['Diya Menon', 'Ananya Iyer', 'Meera Shetty', 'Sara Fernandes', 'Nisha Reddy', 'Zoya Khan', 'Priya Nair', 'Aditi Rao',
  'Kavya Hegde', 'Riya Sharma', 'Sneha Kulkarni', 'Pooja Gowda', 'Tanvi Joshi', 'Ishita Kapoor', 'Shreya Pillai', 'Aisha Siddiqui',
  'Neha Bhat', 'Divya Naidu', 'Mansi Desai', 'Trisha Das', 'Lavanya Raj', 'Rhea Dsouza', 'Simran Kaur', 'Anjali Patil', 'Maya Krishnan'];

const HOMES = ['Bengaluru', 'Bengaluru', 'Bengaluru', 'Mysuru, Karnataka', 'Mangaluru, Karnataka', 'Kochi, Kerala', 'Chennai, Tamil Nadu',
  'Hyderabad, Telangana', 'Pune, Maharashtra', 'Mumbai, Maharashtra', 'Delhi', 'Kolkata, West Bengal', 'Goa', 'Jaipur, Rajasthan',
  'Lucknow, Uttar Pradesh', 'Ahmedabad, Gujarat', 'Chandigarh', 'Bhubaneswar, Odisha'];
const LANGS = ['English, Hindi', 'English, Kannada', 'English, Hindi, Kannada', 'English, Tamil', 'English, Malayalam', 'English, Telugu',
  'English, Marathi, Hindi', 'English, Bengali', 'English, Konkani', 'English, Urdu, Hindi'];

const OPENERS = ['Cafe hopper and weekend explorer', 'Product designer who loves long walks', 'Software engineer by day, foodie by night',
  'Bookworm and board-game nerd', 'Fitness fan and early riser', 'Music lover who never misses a gig', 'Amateur photographer',
  'New-ish to Bangalore and loving it', 'Born-and-raised Bangalorean', 'Marketing person with too many hobbies', 'Grad student and chai addict',
  'Travel lover and city-walk planner', 'Gamer and movie buff', 'Startup person who needs a break from screens', 'Teacher who loves good conversation'];
const MIDDLES = ['I know the best filter coffee spots and hidden bookstores.', "I'm a great listener and easy to talk to.",
  'Happy to show visitors around the city like a local.', 'I always have a plan for the weekend, or happily join yours.',
  'I love trying new food places and finding the best dosa in town.', "I'm the friend who will hype you up and make sure you have fun.",
  'Perfect company for a movie, a match or a museum.', 'Let\'s explore Cubbon Park, Church Street or a new cafe together.'];
const CLOSERS = ['Strictly platonic, always friendly. 🤝', 'Good vibes and good conversation only. ✨', 'Public places, good times, zero drama. 💖',
  "Let's hang out and have a great time as friends. 🙌", 'Respectful, punctual and fun. 😊'];
const TAGS = (a) => ({
  'Coffee & chats': 'Your coffee & conversation buddy ☕', 'Movie buddy': 'First-day-first-show movie buddy 🍿', 'Cafe hopping': 'Cafe hopping across Bengaluru 🧋',
  'Shopping buddy': 'Honest shopping buddy 🛍️', 'Foodie trail': 'Foodie trail guide 🥘', 'Bengaluru city tour': 'Your local Bengaluru guide 🛺',
  'Local guide for visitors': 'Visiting? I\'ll show you around 🧭', 'Concert / event plus-one': 'Gig & event plus-one 🎤', 'Gym / run buddy': 'Gym & run buddy 💪',
  'Gaming': 'Gaming buddy 🎮', 'Board games': 'Board game night regular 🎲', 'Trekking / day trip': 'Day-trip & trek planner ⛰️',
  'Photography walk': 'Photo-walk partner 📸', 'Book club': 'Book club & bookstore buddy 📚', 'Just listen & talk': 'A good listener, always 🫶',
}[a] || `${a} buddy ✨`);


const JOBS = ['Product designer', 'Software engineer', 'Data analyst', 'Marketing manager', 'Architect', 'Chef in training', 'MBA student', 'Content creator',
  'School teacher', 'Physiotherapist', 'UX researcher', 'Startup founder', 'Musician', 'Event planner', 'Travel blogger', 'Fitness coach', 'Law student', 'Photographer'];
const UNIQUE = ['I can name every darshini on 8th Main by smell alone', 'I have visited 19 Indian states on trains only', 'I make my own filter coffee decoction every morning',
  'I once ran a half-marathon dressed as a dosa', 'I speak five languages, badly but confidently', 'I know every word of every RCB anthem', 'I have a plant for every room and I named them all',
  'I can solve a Rubik\'s cube in under a minute', 'I learnt Carnatic violin for 12 years', 'I have tried 60+ biryanis and I keep a ranking', 'I sketch strangers\' dogs at Cubbon Park',
  'I organised a 200-person board game meetup', 'I can cook a full South Indian thali from scratch', 'I collect old Kannada film posters'];
const PROUD = ['Finishing my first full marathon last year', 'Building an app that 10,000 people use', 'Teaching 30 kids to code on weekends', 'Moving cities alone and making it home',
  'Getting into my dream college', 'Running a small home-baking business', 'Trekking to Kedarkantha in winter', 'Raising funds for a local animal shelter', 'My first photo exhibition',
  'Learning to swim at 25', 'Winning an inter-college debate trophy', 'Volunteering at a Bengaluru food bank every month'];
const DREAMS = ['Open a tiny cafe with books and board games', 'Travel through all of the North-East', 'Start a company that helps small shops go online',
  'Run the Bengaluru marathon under 4 hours', 'Write a novel set in old Bangalore', 'See the northern lights', 'Build a school library in my hometown',
  'Learn to scuba dive in the Andamans', 'Play a gig at a real Bengaluru venue', 'Visit every UNESCO site in India'];
const SPOTS = ['Cubbon Park at sunrise', 'Church Street on a weekend', 'Lalbagh Glass House', 'VV Puram food street', 'Ulsoor Lake', 'Nandi Hills', 'Blossom Book House',
  'Malleswaram 8th Cross', 'Sankey Tank', 'Bangalore Palace grounds', 'Koramangala cafes', 'Commercial Street'];
const ASK = ['the best filter coffee in town', 'weekend trek plans', 'startup life', 'Kannada slang', 'indie music', 'board game strategy', 'budget travel', 'photography tips',
  'Bollywood trivia', 'home workouts', 'books worth reading', 'where to eat after midnight'];

/** Small seeded random generator, so every install gets the same 50 profiles. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

export function sampleProfiles(today) {
  const r = rng(2027);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const plusDays = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const people = [];
  for (let i = 0; i < 50; i++) {
    const girl = i % 2 === 1;
    const name = (girl ? GIRLS : BOYS)[Math.floor(i / 2)];
    const acts = [...new Set([pick(ACTIVITIES), pick(ACTIVITIES), pick(ACTIVITIES), pick(ACTIVITIES)])].slice(0, 2 + Math.floor(r() * 3));
    const visiting = i % 7 === 3;
    const home = visiting ? pick(HOMES.filter((h) => h !== 'Bengaluru')) : pick(HOMES);
    const age = 21 + Math.floor(r() * 14);
    const dob = `${new Date().getFullYear() - age - 1}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 27)).padStart(2, '0')}`;
    const start = visiting ? Math.floor(r() * 5) : 0;
    people.push({
      name,
      gender: girl ? 'girl' : 'boy',
      dob,
      locality: pick(LOCALITIES),
      residency: visiting ? 'visiting' : 'local',
      home_city: home,
      visit_from: visiting ? plusDays(start) : null,
      visit_to: visiting ? plusDays(start + 5 + Math.floor(r() * 20)) : null,
      tagline: TAGS(acts[0]),
      bio: `${pick(OPENERS)}. ${pick(MIDDLES)} ${pick(CLOSERS)}`,
      languages: pick(LANGS),
      activities: acts.join('|'),
      rate: 249 + Math.floor(r() * 16) * 50,
      online: r() < 0.35,
      occupation: pick(JOBS),
      unique_fact: pick(UNIQUE),
      achievements: pick(PROUD),
      dreams: pick(DREAMS),
      fav_spot: pick(SPOTS),
      ask_me: pick(ASK),
    });
  }
  return people;
}
