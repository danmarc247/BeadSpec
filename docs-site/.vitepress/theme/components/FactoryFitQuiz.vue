<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'

const props = withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })

interface ChallengeQuestion {
  id: string
  title: string
  prompt: string
  relatedView: string
  relatedLink: string
}

const QUESTIONS: ChallengeQuestion[] = [
  {
    id: 'lost-context',
    title: '1. Lost context across chat threads & sessions',
    prompt:
      'Decisions, requirements, and "what to build next" live in scattered agent chats, so you or your agents repeatedly re-explain context or contradict earlier plans.',
    relatedView: 'OpenSpec Browser & Review Loop',
    relatedLink: '/guide/features/openspec-browser',
  },
  {
    id: 'blocked-work',
    title: '2. Hidden dependencies & parallel work collisions',
    prompt:
      'You run multiple tasks or coding agents in parallel and lose track of what is genuinely ready to claim versus blocked on an unfinished upstream task.',
    relatedView: 'Unified Work (Ready / Board) & Dependency Graph',
    relatedLink: '/guide/features/views',
  },
  {
    id: 'terminal-hunting',
    title: '3. Hunting through terminals for human bottlenecks',
    prompt:
      'You spend time checking tabs, logs, or chats to spot which agent is stuck, waiting for a decision, or ready for a human review turn.',
    relatedView: 'Needs You Inbox',
    relatedLink: '/guide/features/needs-you',
  },
  {
    id: 'token-blindness',
    title: '4. Unclear token spend & stalled specs',
    prompt:
      'It is hard to tell which specs burned significant tokens without landing, or which small changes were genuinely token-efficient.',
    relatedView: 'Cost Analysis & Spend Guardrails',
    relatedLink: '/guide/features/cost-analysis',
  },
  {
    id: 'env-friction',
    title: '5. Multi-environment or multi-tool friction',
    prompt:
      'Your work spans local repos, WSL/SSH machines, external issue trackers (Linear, Jira, GitHub, GitLab), or CLI tools whose versions drift.',
    relatedView: 'Environments, Trackers & Tools Manager',
    relatedLink: '/guide/features/projects',
  },
]

const CHOICES = [
  { value: 0, label: 'Rarely / not an issue' },
  { value: 1, label: 'Sometimes' },
  { value: 2, label: 'Regularly slows us down' },
] as const

const answers = ref<Record<string, number>>({})

const answeredCount = computed(() => Object.keys(answers.value).length)
const allAnswered = computed(() => answeredCount.value === QUESTIONS.length)

const totalScore = computed(() =>
  Object.values(answers.value).reduce((sum, v) => sum + v, 0),
)

const matchedQuestions = computed(() =>
  QUESTIONS.filter(q => (answers.value[q.id] ?? 0) >= 1),
)

const verdict = computed(() => {
  if (!allAnswered.value) return null
  const score = totalScore.value
  if (score <= 2) {
    return {
      tier: 'overkill' as const,
      headline: 'BeadSpec+ is currently overkill for your workflow.',
      summary:
        'You are not hitting enough coordination or visibility friction to justify another layer. A single coding agent and plain Git will stay faster and simpler. Revisit this only if parallel agent work, lost spec context, or token spend actually become painful.',
      nextNote: 'No setup needed — keep your workflow lightweight.',
    }
  }
  if (score <= 6) {
    return {
      tier: 'maybe' as const,
      headline: 'Try and see whether you might get something out of BeadSpec+.',
      summary:
        'A few specific pain points showed up, while other parts of your workflow are already fine. Because every integration besides Beads is optional, you do not need to adopt a full stack — you can test just the areas below, or click through the conceptual simulation first.',
      nextNote: 'Worth a low-commitment look; drop it if it does not save you time.',
    }
  }
  return {
    tier: 'fit' as const,
    headline: 'BeadSpec+ looks like a great fit for you.',
    summary:
      'You are regularly running into the exact coordination, review, and spend-visibility problems that a local software factory control plane is built to organize. Even so, it remains an option: everything stays in your repository as plain files and open CLI tools, so there is no lock-in.',
      nextNote: 'Explore the conceptual simulation or build from source when ready.',
  }
})

function setAnswer(id: string, value: number) {
  answers.value = { ...answers.value, [id]: value }
}

function resetQuiz() {
  answers.value = {}
}
</script>

<template>
  <div class="quiz-wrap">
    <div class="quiz-head" :class="{ compact: props.embedded }">
      <div v-if="!props.embedded" class="quiz-head-copy">
        <span class="quiz-eyebrow">Honest Fit Check · Not a sales pitch</span>
        <h2>Do I need a software factory?</h2>
        <p class="quiz-sub">
          BeadSpec+ is an option, not a requirement. Answer 5 quick questions about how you work with coding agents today
          to see whether it would genuinely help — or whether it would just add unnecessary overhead.
        </p>
      </div>
      <div v-else class="quiz-embedded-label">
        5 quick questions · Honest assessment
      </div>
      <div class="quiz-progress">
        <span>{{ answeredCount }} / {{ QUESTIONS.length }} answered</span>
        <button v-if="answeredCount > 0" type="button" class="quiz-reset" @click="resetQuiz">
          Reset
        </button>
      </div>
    </div>

    <div class="quiz-list">
      <div
        v-for="q in QUESTIONS"
        :key="q.id"
        class="quiz-item"
        :class="{ answered: answers[q.id] !== undefined }"
      >
        <div class="quiz-item-copy">
          <h3>{{ q.title }}</h3>
          <p>{{ q.prompt }}</p>
        </div>
        <div class="quiz-choices" role="radiogroup" :aria-label="q.title">
          <button
            v-for="choice in CHOICES"
            :key="choice.value"
            type="button"
            role="radio"
            :aria-checked="answers[q.id] === choice.value"
            class="quiz-choice"
            :class="{ selected: answers[q.id] === choice.value }"
            @click="setAnswer(q.id, choice.value)"
          >
            {{ choice.label }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="!allAnswered" class="quiz-pending">
      Answer all 5 questions to see an honest assessment.
    </div>

    <section
      v-else-if="verdict"
      class="quiz-result"
      :class="`tier-${verdict.tier}`"
      aria-live="polite"
    >
      <div class="quiz-result-top">
        <span class="quiz-result-label">Assessment ({{ totalScore }} / 10 friction points)</span>
      </div>
      <h3>{{ verdict.headline }}</h3>
      <p class="quiz-result-summary">{{ verdict.summary }}</p>

      <div v-if="matchedQuestions.length > 0 && verdict.tier !== 'overkill'" class="quiz-matches">
        <div class="quiz-matches-title">Views that map to the challenges you flagged:</div>
        <ul>
          <li v-for="m in matchedQuestions" :key="m.id">
            <a :href="withBase(m.relatedLink)">{{ m.relatedView }} →</a>
            <span class="quiz-match-tag">
              ({{ answers[m.id] === 2 ? 'regular friction' : 'occasional friction' }})
            </span>
          </li>
        </ul>
      </div>

      <p class="quiz-result-note">{{ verdict.nextNote }}</p>

      <div class="quiz-result-actions">
        <a v-if="verdict.tier !== 'overkill'" class="quiz-btn quiz-btn-brand" :href="withBase('/demo')">
          Try the simulation →
        </a>
        <a v-if="verdict.tier === 'fit'" class="quiz-btn quiz-btn-ghost" :href="withBase('/guide/installation')">
          Install or build from source
        </a>
        <a v-if="verdict.tier === 'overkill'" class="quiz-btn quiz-btn-ghost" :href="withBase('/demo')">
          Still curious? Glance at the simulation
        </a>
        <button type="button" class="quiz-btn quiz-btn-ghost" @click="resetQuiz">
          Retake
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.quiz-wrap {
  background: var(--bs-bg-0);
  border: 1px solid var(--bs-border-strong);
  border-radius: var(--bs-r-md);
  padding: 24px;
}

.quiz-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}

.quiz-head.compact {
  align-items: center;
  margin-bottom: 16px;
}

.quiz-embedded-label {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: var(--bs-text-3);
}

.quiz-head-copy {
  max-width: 720px;
}

.quiz-eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--vp-c-brand-1);
  margin-bottom: 6px;
}

.quiz-head h2 {
  margin: 0 0 8px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 24px !important;
  line-height: 1.25 !important;
}

.quiz-sub {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.55;
  color: var(--vp-c-text-2);
}

.quiz-progress {
  display: flex;
  align-items: center;
  gap: 10px;
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: var(--bs-text-2);
  padding: 5px 10px;
  border-radius: var(--bs-r-sm);
  border: 1px solid var(--bs-border);
  background: var(--bs-bg-1);
}

.quiz-reset {
  border: none;
  background: transparent;
  color: var(--bs-accent-ink);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}

.quiz-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.quiz-item {
  border: 1px solid var(--bs-border);
  background: var(--bs-bg-1);
  border-radius: var(--bs-r-sm);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: border-color 0.15s ease;
}

.quiz-item.answered {
  border-color: var(--vp-c-divider);
}

.quiz-item-copy h3 {
  margin: 0 0 4px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 15px !important;
  line-height: 1.35 !important;
  color: var(--vp-c-text-1);
}

.quiz-item-copy p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.quiz-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.quiz-choice {
  font-size: 12.5px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: var(--bs-r-sm);
  border: 1px solid var(--bs-border-strong);
  background: var(--bs-bg-0);
  color: var(--bs-text-2);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.quiz-choice:hover {
  border-color: var(--bs-accent-ink);
  color: var(--bs-text-1);
}

.quiz-choice.selected {
  border-color: var(--bs-accent-border);
  background: var(--bs-accent-wash);
  color: var(--bs-text-1);
  font-weight: 600;
}

.quiz-pending {
  margin-top: 14px;
  font-size: 13px;
  color: var(--bs-text-3);
  text-align: center;
  padding: 12px;
  border: 1px dashed var(--bs-border-strong);
  border-radius: var(--bs-r-sm);
}

.quiz-result {
  margin-top: 16px;
  border-radius: var(--bs-r-md);
  padding: 20px;
  border: 1px solid var(--bs-border-strong);
  border-left: 3px solid var(--bs-accent-ink);
  background: var(--bs-bg-1);
}

.quiz-result.tier-fit {
  border-color: var(--vp-c-brand-1);
}

.quiz-result.tier-maybe {
  border-color: #d97706;
}

.quiz-result.tier-overkill {
  border-color: var(--vp-c-border);
}

.quiz-result-label {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--vp-c-text-3);
  margin-bottom: 6px;
}

.quiz-result h3 {
  margin: 0 0 8px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 20px !important;
  line-height: 1.3 !important;
  color: var(--vp-c-text-1);
}

.quiz-result-summary {
  margin: 0 0 12px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}

.quiz-matches {
  margin: 12px 0;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
}

.quiz-matches-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  margin-bottom: 6px;
}

.quiz-matches ul {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}

.quiz-matches a {
  color: var(--vp-c-brand-1);
  font-weight: 500;
  text-decoration: none;
}

.quiz-matches a:hover {
  text-decoration: underline;
}

.quiz-match-tag {
  color: var(--vp-c-text-3);
  font-size: 12px;
  margin-left: 4px;
}

.quiz-result-note {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--vp-c-text-3);
}

.quiz-result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.quiz-btn {
  display: inline-flex;
  align-items: center;
  padding: 8px 14px;
  border-radius: var(--bs-r-sm);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none !important;
  cursor: pointer;
}

.quiz-btn-brand {
  background: var(--bs-accent);
  color: #ffffff !important;
  border: 1px solid var(--bs-accent);
}

.quiz-btn-brand:hover {
  background: var(--bs-accent-hover);
  border-color: var(--bs-accent-hover);
}

.quiz-btn-ghost {
  background: transparent;
  color: var(--vp-c-text-1) !important;
  border: 1px solid var(--vp-c-border);
}

.quiz-btn-ghost:hover {
  border-color: var(--vp-c-brand-1);
}
</style>
