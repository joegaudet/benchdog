# An independent statement of SPEC sections 11.4, 11.5 and 11.7 in Rego. authz-oracle.sh runs
# it with OPA against the files in vectors/authz/. It shares no code with a Benchdog core.
package benchdog.oracle

import rego.v1

# --- Values (11.3) ---

has(c, k) if {
	is_object(c)
	k in object.keys(c)
}

val(x, doc) := object.get(doc, split(x.ref, "."), null) if has(x, "ref")

else := x

num_args(args, doc) := [a, b] if {
	a := val(args[0], doc)
	b := val(args[1], doc)
	is_number(a)
	is_number(b)
}

list_has(args, doc) if {
	b := val(args[1], doc)
	is_array(b)
	some item in b
	item == val(args[0], doc)
}

# A leaf: a boolean or a comparison.
leaf(c, doc) := c if is_boolean(c)

else := equal(val(c.eq[0], doc), val(c.eq[1], doc)) if has(c, "eq")

else := equal(val(c.ne[0], doc), val(c.ne[1], doc)) == false if has(c, "ne")

else := true if {
	has(c, "in")
	list_has(c["in"], doc)
}

else := false if has(c, "in")

else := true if {
	has(c, "lt")
	[a, b] := num_args(c.lt, doc)
	a < b
}

else := true if {
	has(c, "lte")
	[a, b] := num_args(c.lte, doc)
	a <= b
}

else := true if {
	has(c, "gt")
	[a, b] := num_args(c.gt, doc)
	a > b
}

else := true if {
	has(c, "gte")
	[a, b] := num_args(c.gte, doc)
	a >= b
}

else := false

# Rego has no recursion, so each level calls the level below it. Four levels are enough for
# the vectors.
c1(c, doc) := count([x | some x in c.and; leaf(x, doc)]) == count(c.and) if has(c, "and")

else := count([x | some x in c.or; leaf(x, doc)]) > 0 if has(c, "or")

else := leaf(c["not"], doc) == false if has(c, "not")

else := leaf(c, doc)

c2(c, doc) := count([x | some x in c.and; c1(x, doc)]) == count(c.and) if has(c, "and")

else := count([x | some x in c.or; c1(x, doc)]) > 0 if has(c, "or")

else := c1(c["not"], doc) == false if has(c, "not")

else := leaf(c, doc)

c3(c, doc) := count([x | some x in c.and; c2(x, doc)]) == count(c.and) if has(c, "and")

else := count([x | some x in c.or; c2(x, doc)]) > 0 if has(c, "or")

else := c2(c["not"], doc) == false if has(c, "not")

else := leaf(c, doc)

c4(c, doc) := count([x | some x in c.and; c3(x, doc)]) == count(c.and) if has(c, "and")

else := count([x | some x in c.or; c3(x, doc)]) > 0 if has(c, "or")

else := c3(c["not"], doc) == false if has(c, "not")

else := leaf(c, doc)

# --- Permissions (11.1) ---

pattern_matches(pat, _) if pat == "*"

pattern_matches(pat, perm) if pat == perm

pattern_matches(pat, perm) if {
	endswith(pat, ".*")
	startswith(perm, trim_suffix(pat, "*"))
}

any_matches(patterns, perm) if {
	some pat in patterns
	pattern_matches(pat, perm)
}

# --- Decision (11.5) ---

rule_names(policy, effect, perm, doc) := sort([r.name |
	some r in policy.rules
	r.effect == effect
	any_matches(r.permissions, perm)
	c4(r.when, doc)
])

decide(policy, principal, action, resource, context) := d if {
	perm := concat(".", [resource.kind, action])
	doc := {"principal": principal, "resource": resource, "context": context}
	denies := rule_names(policy, "deny", perm, doc)
	roles := sort([r |
		some r in principal.roles
		any_matches(object.get(policy.roles, [r, "permissions"], []), perm)
	])
	perms := sort([p | some p in object.get(principal, "permissions", []); pattern_matches(p, perm)])
	allows := rule_names(policy, "allow", perm, doc)
	d := pick(denies, roles, perms, allows)
}

pick(denies, roles, perms, allows) := {"allow": false, "reason": "DENY", "policy": concat("", ["rule:", denies[0]])} if count(denies) > 0

else := {"allow": true, "reason": "ALLOW", "policy": concat("", ["role:", roles[0]])} if count(roles) > 0

else := {"allow": true, "reason": "ALLOW", "policy": concat("", ["permission:", perms[0]])} if count(perms) > 0

else := {"allow": true, "reason": "ALLOW", "policy": concat("", ["rule:", allows[0]])} if count(allows) > 0

else := {"allow": false, "reason": "NO_MATCH"}

decide_failures contains c.name if {
	some c in input.decide.cases
	got := decide(input.decide.policy, c.principal, c.action, c.resource, c.context)
	got != c.expect
}

# --- Plans (11.7): the matched samples must be the allowed samples. ---

plan_allowed(c) := sort([r.id |
	some r in c.resources
	decide(input.plan.policy, c.principal, c.action, r, c.context).allow
])

plan_failures contains c.name if {
	some c in input.plan.cases
	plan_allowed(c) != sort(c.expect.matches)
}

plan_failures contains c.name if {
	some c in input.plan.cases
	c.expect.plan == "always"
	count(plan_allowed(c)) != count(c.resources)
}

plan_failures contains c.name if {
	some c in input.plan.cases
	c.expect.plan == "never"
	count(plan_allowed(c)) != 0
}

# --- Merge (11.4) ---

claim_grants(c) := [g |
	some role in c.claimRoles
	g := object.union({"subject": c.principal.id, "role": role}, tenant_of(c.principal))
]

tenant_of(p) := {"tenant": p.tenant} if p.tenant

else := {}

in_scope(g, t) if {
	not g.tenant
	not g.resource
}

in_scope(g, t) if {
	not g.resource
	g.tenant == t.tenant
}

in_scope(g, t) if {
	g.resource.kind == t.resource.kind
	g.resource.id == t.resource.id
	not g.tenant
}

in_scope(g, t) if {
	g.resource.kind == t.resource.kind
	g.resource.id == t.resource.id
	g.tenant == t.tenant
}

effective(c) := sort([r | some r in (allowed - denied)]) if {
	all := array.concat(claim_grants(c), c.grants)
	mine := [g | some g in all; g.subject == c.principal.id; in_scope(g, c.target)]
	allowed := {g.role | some g in mine; object.get(g, "effect", "allow") == "allow"}
	denied := {g.role | some g in mine; g.effect == "deny"}
}

merge_failures contains c.name if {
	some c in input.merge.cases
	effective(c) != c.roles
}

result := {
	"decide": {"cases": count(input.decide.cases), "failures": decide_failures},
	"plan": {"cases": count(input.plan.cases), "failures": plan_failures},
	"merge": {"cases": count(input.merge.cases), "failures": merge_failures},
}
