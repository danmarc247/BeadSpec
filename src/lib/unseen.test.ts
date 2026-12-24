import { describe, expect, it } from 'vitest'
import {
  addIssueNews, issueNewsParts, issueNewsSentence, newsLabel, planNewsParts, planNewsSentence, type IssueNews, type PlanNews,
} from './unseen'

const issue = (over: Partial<IssueNews> = {}): IssueNews => ({ is_new: false, status_before: null, text: false, comments: 0, ...over })
const plan = (over: Partial<PlanNews> = {}): PlanNews => ({ is_new: false, closed: false, text: false, tasks_done: 0, ...over })

describe('what is new about an issue', () => {
  it('names the status it had, the comments and the text', () => {
    const news = issue({ status_before: 'in_progress', comments: 2, text: true })
    expect(newsLabel(issueNewsParts(news))).toBe('Was In Progress · 2 new comments · text changed')
    expect(issueNewsSentence(news, 'closed')).toBe(
      'Since you last looked: status changed from In Progress to Closed, 2 new comments, text changed.')
  })

  it('says only that a new issue is new', () => {
    expect(newsLabel(issueNewsParts(issue({ is_new: true })))).toBe('New')
    expect(issueNewsSentence(issue({ is_new: true }), 'open')).toBe('You have not opened this issue yet.')
  })

  it('keeps the first status and adds up comments while the issue stays open', () => {
    const both = addIssueNews(issue({ status_before: 'open', comments: 1 }), issue({ status_before: 'in_progress', comments: 1, text: true }))
    expect(both).toEqual(issue({ status_before: 'open', comments: 2, text: true }))
    expect(addIssueNews(null, issue({ text: true }))).toEqual(issue({ text: true }))
    expect(addIssueNews(null, null)).toBeNull()
  })
})

describe('what is new about a plan', () => {
  it('counts the tasks that were ticked', () => {
    expect(newsLabel(planNewsParts(plan({ tasks_done: 1 })))).toBe('1 more task done')
    expect(planNewsSentence(plan({ closed: true, tasks_done: 3 }))).toBe('Since you last looked: closed, 3 more tasks done.')
  })
})
