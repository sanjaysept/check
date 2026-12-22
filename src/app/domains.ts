// The ten domains the cover's globe cuts through. The volumes stay technical; these are
// what the assistant can research on request, so each one carries a question to start from.
export interface Domain { id: string; name: string; line: string; ask: string; question: string }

export const DOMAINS: Domain[] = [
  { id: 'world', name: 'World', line: 'News and events, from any country', ask: 'the world', question: 'What are the most important world events of the last few days, with sources?' },
  { id: 'climate', name: 'Climate', line: 'Storms, seasons and a warming planet', ask: 'climate', question: 'What are the most important climate and weather developments this week, with sources?' },
  { id: 'oceans', name: 'Oceans', line: 'Currents, reefs and shipping lanes', ask: 'oceans', question: 'What is new in ocean science and shipping this month, with sources?' },
  { id: 'cities', name: 'Cities', line: 'Architecture, transport and planning', ask: 'cities', question: 'Which new buildings, transport projects or city plans are worth knowing about this month, with sources?' },
  { id: 'space', name: 'Space', line: 'Launches, telescopes and other worlds', ask: 'space', question: 'What happened in spaceflight and astronomy this week, with sources?' },
  { id: 'life', name: 'Life', line: 'Genes, cells and medicine', ask: 'life science', question: 'What are the most significant biology and medicine results this month, with sources?' },
  { id: 'mind', name: 'Mind', line: 'Brains, memory and behaviour', ask: 'the mind', question: 'What are the most interesting recent findings in neuroscience and psychology, with sources?' },
  { id: 'machines', name: 'Machines', line: 'Robotics, energy and engineering', ask: 'machines', question: 'What is new in robotics, energy and engineering this month, with sources?' },
  { id: 'markets', name: 'Markets', line: 'Companies, trade and money', ask: 'markets', question: 'What moved technology companies and markets this week, with sources?' },
  { id: 'language', name: 'Language', line: 'Scripts, books and culture', ask: 'language', question: 'What is new in books, languages and culture this month, with sources?' },
];
