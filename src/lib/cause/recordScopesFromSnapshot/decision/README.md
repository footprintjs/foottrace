# Matching a public Boolean decision

A caller may give `recordScopesFromSnapshot` an independent, authorized
`decisionPolicy`. The caller identifies the saved root run and one deciding
execution. The policy describes a public two-rule table on one flat Boolean
key, with a single equality in each rule. Set `trueRuleIndex` to 0 for
true-first and 1 for false-first. Disclosing which condition matched reveals
the Boolean to anyone who knows the rule order, so omit the option for private decisions.

```ts
const { scopes, gaps, decisionMatch } = recordScopesFromSnapshot(saved, {
  decisionPolicy: { logRunId, runtimeStageId, key: 'timedOut', trueRuleIndex: 1 },
});
```

Without the option the result has no `decisionMatch` property. With it,
`status: 'matched'` means that a recorded filter condition returned true,
its rule won, and execution entered the identified direct branch. It does
not mean the input was true. The input satisfies the policy's true test
only when the matched rule index is the declared true index. Compare the
actual branch with a separately trusted business policy before claiming
a routing mistake.

The match joins the saved evaluated prefix, stage reads, winning attempt,
committed value, direct child, event display name and control dependency.
Native and read-source invocation counters, when present, must each show
one function entry for the writer, deciding stage and branch entry.
These counters do not describe every retry or the calls inside a stage.
The winning rule label must agree with the event and recorded control
link. The optional receipt omits labels. Ordinary scope data can still
include rule labels. Repeated reads must all refer to the same committed flag. The receipt does
not assign a particular read ordinal to one equality. It discloses only
execution and condition coordinates. It does not repeat the comparison on
live data, infer a result from rule order, or authenticate the saved bytes.

Defaults, selectors, hidden inputs, a missing read, unsupported tables,
ambiguous attempts or conflicting identities leave the result unknown.
Only sequential direct root dispatch is supported. Independent control
edges and reads remain available. Keep the snapshot itself protected,
including the ordinary scope data returned alongside this optional result.
