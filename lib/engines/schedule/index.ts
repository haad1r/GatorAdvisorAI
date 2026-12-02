/**
 * The section schedule engine (the project README's "Schedule Builder" and
 * "Registration Planner"). See README.md here.
 *
 *   checkRegistration(catalog, record, { term, sections, ... })   RegistrationCheck
 *   generateSchedules(catalog, record, sections, request)         ScheduleGeneration
 *   compareSections(a, b), compareWithBlocked(section, blocked)   Comparison
 *   meetingFromScheduleMeeting(m), meetingFromRow(row)            Meeting
 */
export * from "./schemas";
export { meetingFromRow, meetingFromScheduleMeeting, type ScheduleMeetingRow } from "./adapters";
export { compareSections, compareWithBlocked, timesKnown, type Comparison } from "./conflicts";
export { checkRegistration, UF_MAX_CREDITS } from "./registration";
export { generateSchedules, type GenerateRuntime } from "./generate";
