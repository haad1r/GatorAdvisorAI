/*
 * Builds the subject_default course tags (#11 step 2) from the committed catalog
 * and the appendix of docs/recommendations/interest-list.md.
 *
 *   node scripts/build-course-tags.ts           # rewrite the output
 *   node scripts/build-course-tags.ts --check   # fail if the committed output is stale
 *
 * A "subject" is the catalog department page a course is listed on (dept_slug).
 * Deterministic: no network, no model, no timestamps. These tags are NOT reviewed
 * against course descriptions, so they never feed the Q2 (lower interest) penalty.
 */
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"

export const TAG_VERSION = "tags_v1"
export const GENERATOR_VERSION = "subject_default_v1"
export const OUTPUT = "data/recommendations/course-tags-v1.json"
const CATALOG = "data/catalog/courses.csv"

/** interest id -> department pages, following the appendix subject by subject. */
export const SUBJECTS: Record<string, string[]> = {
  programming_software: ["computer_and_information_science_and_engineering", "digital_worlds_institute"],
  ai_data: ["statistics", "information_systems"],
  engineering_design: [
    "engineering_", "agricultural_and_biological_engineering", "biomedical_engineering", "chemical_engineering",
    "civil_and_coastal_engineering", "electrical_and_computer_engineering", "environmental_engineering_sciences",
    "industrial_and_systems_engineering", "materials_science_and_engineering", "mechanical_and_aerospace_engineering",
    "nuclear_and_radiological_engineering", "packaging_science",
  ],
  construction_planning: ["construction_management", "urban_and_regional_planning", "sustainability_and_the_built_environment"],
  math_physical_sciences: ["mathematics", "physics", "astronomy_and_astrophysics", "chemistry", "geology"],
  life_sciences: [
    "biological_sciences", "biochemistry-and-molecular-biology", "microbiology_and_cell_science",
    "entomology_and_nematology", "plant_pathology",
  ],
  environment_agriculture: [
    "agricultural_and_life_sciences_general", "agricultural_education_and_communication", "agricultural_operations_management",
    "agronomy", "agl_ag_horticultural_sciences", "soil_and_water_sciences", "environmental_science",
    "forest_resources_and_conservation", "agl_ag_sfrc_geomatics", "food_and_resource_economics", "food_science_and_human_nutrition",
  ],
  animals_wildlife: ["animal_sciences", "veterinary_medical_sciences", "wildlife_ecology_and_conservation", "fisheries_and_aquatic_sciences"],
  health_medicine: [
    "medicine", "nursing", "pharmacy", "public_health", "health_professions", "health_science", "health_education_and_behavior",
    "pbh_hp_occupational_therapy", "pbh_hp_spch_lang_hear_sci", "clinical_and_health_psychology", "food_science_and_human_nutrition",
  ],
  sports_fitness: ["applied_physiology_and_kinesiology", "sport-management"],
  business_management: ["business", "management", "marketing", "innovation_academy", "tourism_recreation_and_sport_management"],
  finance_accounting: ["accounting", "economics", "finance", "food_and_resource_economics"],
  media_communication: [
    "advertising", "journalism", "mass_communication", "public_relations", "film_and_media_studies",
    "dial_center_for_written_and_oral_communication",
  ],
  visual_arts_design: ["architecture", "art_and_art_history", "fine_arts", "interior_design", "landscape_architecture"],
  performing_arts_music: ["music", "theatre_and_dance"],
  writing_literature: ["english", "writing_program"],
  languages_global: [
    "foreign_languages_and_literatures", "african_languages", "hispanic_latin_american_languages_literatures_linguistics",
    "linguistics", "european_studies", "african_studies", "latin_american_studies",
  ],
  history_culture_philosophy: [
    "history", "philosophy", "las_ls_religion", "classics", "medieval_and_early_modern_studies", "jewish_studies", "hamilton",
  ],
  politics_law: ["political_science", "hamilton"],
  society_social_sciences: ["las_ls_sociology", "anthropology", "criminology", "geography", "womens_studies", "african_american_studies"],
  psychology_behavior: ["psychology", "clinical_and_health_psychology", "family_youth_and_community_sciences"],
  education_teaching: ["school_of_human_development", "school_of_special_education", "school_of_teaching_and_learning"],
}

/**
 * The appendix lists Fire and Emergency Services under health, but its courses sit
 * on the Construction Management page, so they are told apart by course prefix.
 */
export const FIRE_AND_EMERGENCY = { subject: "construction_management", prefixes: ["ems", "fes", "ffp"], interests: ["health_medicine"] }

/** Subjects the appendix leaves out on purpose. Their courses get no tag. */
export const UNMAPPED: Record<string, string> = {
  career_development_program: "program label",
  honors_program: "program label",
  interdisciplinary_studies: "program label",
  military_science_: "undecided in the interest list",
}

export function buildCourseTags(csvText: string) {
  const text = csvText.replace(/\r\n/g, "\n")
  const rows: Record<string, string>[] = parseCsv(text)
  const bySubject = new Map<string, string[]>()
  for (const [interest, subjects] of Object.entries(SUBJECTS))
    for (const subject of subjects) bySubject.set(subject, [...(bySubject.get(subject) ?? []), interest])

  const courses: Record<string, string[]> = {}
  const perInterest: Record<string, number> = Object.fromEntries(Object.keys(SUBJECTS).map((i) => [i, 0]))
  const unmapped: Record<string, number> = {}
  const catalogYears = new Set<string>()
  const seen = new Set<string>()
  for (const row of [...rows].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const subject = row.dept_slug
    seen.add(subject)
    catalogYears.add(row.catalog_year)
    const fire = subject === FIRE_AND_EMERGENCY.subject && FIRE_AND_EMERGENCY.prefixes.includes(row.id.slice(0, 3))
    const interests = fire ? FIRE_AND_EMERGENCY.interests : bySubject.get(subject)
    if (interests) {
      courses[row.id] = interests
      for (const interest of interests) perInterest[interest]++
    } else if (subject in UNMAPPED) unmapped[subject] = (unmapped[subject] ?? 0) + 1
    // A new department page must be mapped, or left out, by a person.
    else throw new Error(`Subject "${subject}" is neither mapped nor listed as unmapped`)
  }
  const stale = [...bySubject.keys(), ...Object.keys(UNMAPPED)].filter((s) => !seen.has(s))
  if (stale.length) throw new Error(`Mapped subjects missing from the catalog: ${stale.join(", ")}`)
  if (catalogYears.size !== 1) throw new Error("Expected one catalog year")

  return {
    tag_version: TAG_VERSION,
    interest_list_version: "interests_v1",
    source: "subject_default",
    provenance: {
      generator: "scripts/build-course-tags.ts",
      generator_version: GENERATOR_VERSION,
      mapping: "docs/recommendations/interest-list.md (appendix)",
      input: CATALOG,
      input_sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      catalog_year: [...catalogYears][0],
    },
    coverage: {
      courses: rows.length,
      tagged: Object.keys(courses).length,
      untagged: rows.length - Object.keys(courses).length,
      subjects: seen.size,
      mapped_subjects: bySubject.size,
      unmapped_subjects: Object.fromEntries(
        Object.keys(unmapped).sort().map((s) => [s, { courses: unmapped[s], reason: UNMAPPED[s] }]),
      ),
      courses_per_interest: perInterest,
    },
    courses,
  }
}

/** One course per line, so a catalog refresh gives a readable diff. */
export function serialize({ courses, ...header }: ReturnType<typeof buildCourseTags>) {
  const lines = Object.entries(courses).map(([id, interests]) => `    ${JSON.stringify(id)}: ${JSON.stringify(interests)}`)
  return `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "courses": {\n${lines.join(",\n")}\n  }\n}\n`
}

function main() {
  const result = buildCourseTags(readFileSync(CATALOG, "utf8"))
  const output = serialize(result)
  if (process.argv.includes("--check")) {
    if (readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n") !== output) throw new Error(`${OUTPUT} is stale; run this script`)
    return
  }
  writeFileSync(OUTPUT, output)
  console.log(JSON.stringify(result.coverage, null, 2))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main()
