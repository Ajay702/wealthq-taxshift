// Looks rules up for the calculator and records every problem it meets instead of guessing.
// The policy reads `issues` afterwards to decide answer / ask / abstain.

import { RULES, rulesAt, type Concept, type Rule } from './rules.ts'

export type Issue =
  | { kind: 'no_rule'; concept: Concept; date: string }
  | { kind: 'unverified_section'; rule: Rule }
  | { kind: 'conflict'; concept: Concept; rules: Rule[] } // records disagree on a value
  | { kind: 'section_conflict'; concept: Concept; rules: Rule[] } // same value, sources disagree on the number
  | { kind: 'pending_change'; concept: Concept; rules: Rule[] } // a proposed or reported change overlaps
  | { kind: 'out_of_scope'; reason: string }

export class Resolver {
  used = new Map<string, Rule>()
  issues: Issue[] = []
  rules: Rule[]
  constructor(rules: Rule[] = RULES) {
    this.rules = rules
  }

  /** The enacted rule for a concept on a date. Returns the first enacted record even when there are issues, so a
   *  scenario can still be shown; the issues decide whether it may be presented as an answer. */
  use(concept: Concept, date: string, pick: (r: Rule) => boolean = () => true): Rule | null {
    const all = rulesAt(concept, date, this.rules).filter(pick)
    const pend = all.filter((r) => r.status !== 'enacted')
    const en = all.filter((r) => r.status === 'enacted')
    if (pend.length) this.add({ kind: 'pending_change', concept, rules: pend })
    if (!en.length) {
      this.add({ kind: 'no_rule', concept, date })
      return null
    }
    if (en.length > 1) {
      const sameValue = en.every((r) => JSON.stringify(r.params) === JSON.stringify(en[0].params))
      const sameSection = en.every((r) => r.section === en[0].section)
      if (!sameValue) this.add({ kind: 'conflict', concept, rules: en })
      else if (!sameSection) this.add({ kind: 'section_conflict', concept, rules: en })
    }
    const r = en[0]
    if (r.section === null) this.add({ kind: 'unverified_section', rule: r })
    this.used.set(r.id, r)
    return r
  }

  /** Read a rule's parameters without citing it (used to decide whether the rule matters at all). */
  peek(concept: Concept, date: string, pick: (r: Rule) => boolean = () => true): Rule | null {
    return rulesAt(concept, date, this.rules).filter((r) => r.status === 'enacted' && pick(r))[0] ?? null
  }

  add(i: Issue) {
    const key = JSON.stringify([i.kind, 'concept' in i ? i.concept : '', 'rule' in i ? i.rule.id : '', 'rules' in i ? i.rules.map((r) => r.id) : ''])
    if (!this.issues.some((x) => JSON.stringify([x.kind, 'concept' in x ? x.concept : '', 'rule' in x ? x.rule.id : '', 'rules' in x ? x.rules.map((r) => r.id) : '']) === key))
      this.issues.push(i)
  }
}
