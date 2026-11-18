const concepts = [
  {
    name: 'photosynthesis',
    title: 'Photosynthesis',
    explanation: 'Plants use light energy to turn water and carbon dioxide into sugars they can use for energy and growth. Oxygen is released as a by-product.',
    analogy: 'Think of a leaf as a tiny solar-powered kitchen: sunlight supplies the energy, water and carbon dioxide are ingredients, and sugar is the stored food.',
  },
  {
    name: 'recursion',
    title: 'Recursion',
    explanation: 'In programming, recursion is when a function solves a problem by calling itself on a smaller version of that problem. It needs a base case to stop.',
    analogy: 'Imagine opening nested boxes: each box contains a smaller box, until you reach the final empty box. That stopping point is the base case.',
  },
  {
    name: 'database',
    title: 'Databases',
    explanation: 'A database is an organized collection of information that software can store, search, update, and retrieve. A relational database organizes information into tables connected by shared keys.',
    analogy: 'A table is like a spreadsheet: rows are records, columns are fields, and a key helps identify or connect a record.',
  },
  {
    name: 'algebra',
    title: 'Algebra',
    explanation: 'Algebra uses symbols, such as x, to represent unknown or changing values. An equation says two expressions are equal, and solving it means finding values that make that equality true.',
    analogy: 'Treat an equation like a balanced scale: whatever operation you do to one side, do to the other to keep it balanced.',
  },
  {
    name: 'cybersecurity',
    title: 'Cybersecurity',
    explanation: 'Cybersecurity is the practice of protecting devices, accounts, networks, and data from unauthorized access or disruption. Common foundations include strong authentication, updates, backups, and careful handling of links and files.',
    analogy: 'Think of it like securing a building: locks, access badges, alarms, and emergency plans each help protect a different part.',
  },
  {
    name: 'machine learning',
    title: 'Machine learning',
    explanation: 'Machine learning is a way to build software that finds patterns in examples and uses those patterns to make predictions or decisions. Its results depend on the quality and relevance of the data it learned from.',
    analogy: 'It is like learning to recognize fruit from labeled examples: the system uses patterns it has seen, but unfamiliar examples can still confuse it.',
  },
]

function findConcept(prompt) {
  const normalized = prompt.toLowerCase()
  return concepts.find(({ name }) => normalized.includes(name))
}

function answerPracticeQuestion(concept) {
  if (!concept) {
    return 'Try this: explain one key idea from your lesson in your own words, then give a real-world example. Check your explanation against your notes and correct anything you missed.'
  }

  const questions = {
    photosynthesis: 'Which two ingredients do plants use with light energy to make sugar?',
    recursion: 'What condition must a recursive function have so it does not call itself forever?',
    database: 'In a relational database, what can a shared key help connect?',
    algebra: 'If you add 4 to one side of an equation, what must you do to the other side to keep it balanced?',
    cybersecurity: 'Name one basic practice that helps protect an online account.',
    'machine learning': 'Why can a machine-learning model give unreliable results on examples unlike its training data?',
  }
  const answers = {
    photosynthesis: 'Water and carbon dioxide.',
    recursion: 'A base case that stops the recursion.',
    database: 'Related records in different tables.',
    algebra: 'Add 4 there too.',
    cybersecurity: 'For example, use a unique password and multi-factor authentication.',
    'machine learning': 'It may not have learned patterns that apply to those examples.',
  }
  return `Question: ${questions[concept.name]}\n\nAnswer: ${answers[concept.name]}`
}

export function generateDemoAnswer(prompt) {
  const normalized = prompt.trim().toLowerCase()
  const concept = findConcept(normalized)

  if (/\b(quiz|practice|test me|question)\b/.test(normalized)) {
    return answerPracticeQuestion(concept)
  }

  if (/\b(study plan|plan for|prepare|preparing|exam|revision)\b/.test(normalized)) {
    return 'A simple study plan:\n1. Choose one specific topic and a short study block (about 25 minutes).\n2. Review your notes briefly, then close them and recall the main ideas from memory.\n3. Try a practice question, check your answer, and schedule a short review for tomorrow.\n\nBreak larger topics into smaller sessions and include rest between them.'
  }

  if (/\b(summarize|summary|summarise)\b/.test(normalized)) {
    return 'To summarize a lesson, identify its main idea, write down three supporting points, and explain how they connect in your own words. Then compare your summary with the lesson to check for missing or incorrect details.'
  }

  if (/\b(hello|hi|hey)\b/.test(normalized)) {
    return 'Hi! I can explain a few study topics, suggest a study plan, or give you a practice question. Try asking about photosynthesis, recursion, databases, algebra, cybersecurity, or machine learning.'
  }

  if (concept) {
    return `${concept.title}\n${concept.explanation}\n\nA way to picture it: ${concept.analogy}`
  }

  return 'I’m a small demo study guide, so I can answer questions about photosynthesis, recursion, databases, algebra, cybersecurity, and machine learning. I can also suggest a study plan, show how to summarize a lesson, or give you a practice question. Try one of those topics.'
}
