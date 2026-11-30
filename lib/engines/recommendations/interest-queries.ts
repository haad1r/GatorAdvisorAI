/*
 * What the embedding model is asked for each interest (interests_v1): a few short
 * descriptions in course-description language, one per part of the interest, written
 * from the subject appendix in docs/recommendations/interest-list.md. A course is
 * scored by its best one, so one part (religion) can't crowd out another (history).
 *
 * Written by an AI assistant and not reviewed by a person. Changing a query means
 * rebuilding the vectors (a test fails until you do) and re-running
 * scripts/evaluate-course-vectors.ts. The scripts import this file directly under
 * Node, so it has no imports.
 */
export const INTEREST_QUERIES: Readonly<Record<string, readonly string[]>> = {
  programming_software: [
    "Computer programming in languages such as Python, Java and C++",
    "Software engineering: designing, building and testing software applications",
    "Computer science: data structures, algorithms and operating systems",
    "Digital media, game development and interactive software",
  ],
  ai_data: [
    "Artificial intelligence and machine learning",
    "Data science: data analysis, data mining and visualization",
    "Statistics, probability and statistical modeling",
    "Information systems, databases and business analytics",
  ],
  engineering_design: [
    "Engineering design: building and testing devices, machines and prototypes",
    "Mechanical and aerospace engineering: mechanics, thermodynamics and manufacturing",
    "Electrical and computer engineering: circuits, electronics and signals",
    "Biomedical, chemical, materials, civil and environmental engineering",
  ],
  construction_planning: [
    "Construction management: building materials, methods, estimating and scheduling",
    "Urban and regional planning: cities, land use, housing and transportation",
    "Sustainability and the built environment, historic preservation",
  ],
  math_physical_sciences: [
    "Mathematics: calculus, algebra, geometry and mathematical proofs",
    "Physics: mechanics, electricity, magnetism, waves and energy",
    "Chemistry: general, organic and physical chemistry",
    "Astronomy and geology: planets, stars, rocks and the Earth",
  ],
  life_sciences: [
    "Biology: cells, genetics, evolution and ecology",
    "Microbiology, immunology and bacteria",
    "Biochemistry and molecular biology",
    "Botany, zoology and entomology: plants, animals and insects",
  ],
  environment_agriculture: [
    "Agriculture: growing crops, plant production and farming",
    "Environmental science: ecosystems, soil, water and conservation",
    "Horticulture, forestry and natural resources",
    "Food science: food production, processing and safety",
  ],
  animals_wildlife: [
    "Animal science: livestock, horses, animal nutrition and reproduction",
    "Veterinary medicine: animal health and disease",
    "Wildlife ecology and conservation of wild animals",
    "Fisheries and aquatic animals: fish, marine life and aquaculture",
  ],
  health_medicine: [
    "Medicine and nursing: patient care, clinical practice, disease and treatment",
    "Public health: epidemiology, disease prevention and health care systems",
    "Human anatomy, physiology, pathophysiology and pharmacology",
    "Health professions: pharmacy, occupational therapy, rehabilitation and communication disorders",
  ],
  sports_fitness: [
    "Exercise physiology, strength training and physical fitness",
    "Human movement: biomechanics, kinesiology and motor learning",
    "Sport management: the sports industry, sport marketing and events",
    "Athletes, coaching, sport psychology and sport nutrition",
  ],
  business_management: [
    "Business management: organizations, leadership, strategy and human resources",
    "Marketing: consumer behavior, sales and advertising products",
    "Entrepreneurship: starting a new venture or company",
    "Tourism, hospitality and event management, supply chain operations",
  ],
  finance_accounting: [
    "Accounting: financial statements, auditing and taxation",
    "Finance: investments, capital markets, banking and financial management",
    "Economics: microeconomics, macroeconomics and econometrics",
    "Insurance, real estate and agricultural economics",
  ],
  media_communication: [
    "Journalism: news reporting, writing and editing",
    "Advertising and public relations campaigns",
    "Mass communication, social media and media studies",
    "Film, television, radio and media production, public speaking",
  ],
  visual_arts_design: [
    "Studio art: drawing, painting, sculpture, photography and printmaking",
    "Art history: the study of artworks, artists and museums",
    "Architectural design and interior design studio",
    "Landscape architecture and graphic design",
  ],
  performing_arts_music: [
    "Music: performance, music theory, ensemble and composition",
    "Music history and world music",
    "Theatre: acting, directing, stagecraft and costume design",
    "Dance: technique, choreography and performance",
  ],
  writing_literature: [
    "Literature: reading and interpreting novels, poetry and drama",
    "Creative writing: fiction, poetry and nonfiction workshop",
    "English and American literature",
    "Academic, argumentative and professional writing and rhetoric",
  ],
  languages_global: [
    "Learning a foreign language: speaking, listening, reading and grammar",
    "Linguistics: the structure and use of human language",
    "Spanish, French, German, Chinese, Japanese, Arabic, Russian or Italian language",
    "Global and area studies: European, African and Latin American cultures",
  ],
  history_culture_philosophy: [
    "History: events, societies and political change in the past, United States and European history",
    "Philosophy: ethics, logic, knowledge and the great philosophers",
    "Religion: world religions, sacred texts and religious traditions",
    "Ancient Greece and Rome, classical civilization and the medieval world",
  ],
  politics_law: [
    "Political science: government, elections, parties and public policy",
    "Law: constitutional law, courts, civil liberties and legal reasoning",
    "International relations, foreign policy and comparative politics",
    "Political theory, citizenship and democracy",
  ],
  society_social_sciences: [
    "Sociology: society, social inequality, families and social problems",
    "Anthropology and archaeology: human cultures",
    "Criminology and criminal justice: crime, policing and punishment",
    "Geography, and studies of gender, sexuality, race and African American experience",
  ],
  psychology_behavior: [
    "Psychology: the mind, behavior and mental processes",
    "Clinical psychology: mental disorders, therapy and counseling",
    "Cognitive and social psychology: memory, perception and how people influence each other",
    "Developmental psychology: children, adolescents, aging and families",
  ],
  education_teaching: [
    "Education: teaching methods and classroom instruction in schools",
    "Educational psychology and how students learn",
    "Special education and teaching students with disabilities",
    "Elementary and early childhood education, curriculum and teacher preparation",
  ],
}
