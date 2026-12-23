import issuesJsonl from '../../test-data/harbor/issues.jsonl?raw'
import project from '../../test-data/harbor/project.json'
import dataset from '../../test-data/harbor/trackers.json'
import { loadIssues, type SeedIssue } from '../../test-data/seed'
import { loadTrackers, trackerLinks, type Tracker, type TrackerId, type TrackerLink } from '../../test-data/trackers'
import { NOW } from './data'

// The issue trackers of the sample project. The mock servers in scripts/trackers use the same
// data. No view shows it yet.

export const TRACKERS: Record<TrackerId, Tracker> = loadTrackers(dataset, project, NOW).trackers

/** Every upstream issue with its bead, OpenSpec change, pull request and sync state. */
export const TRACKER_LINKS: TrackerLink<SeedIssue>[] = trackerLinks(TRACKERS, loadIssues(issuesJsonl, project, { now: NOW }))
