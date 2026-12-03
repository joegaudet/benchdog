// Checks spec/: every vector file is valid against the JSON Schemas, and the schemas refuse the
// mistakes that the spec says a writer must refuse.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { parse as parseYaml } from 'yaml'

const spec = new URL('../spec/', import.meta.url)
const json = path => JSON.parse(readFileSync(new URL(path, spec), 'utf8'))

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true })
addFormats(ajv)
for (const file of readdirSync(new URL('schema/', spec))) ajv.addSchema(json(`schema/${file}`))
const schema = name => ajv.getSchema(`https://joegaudet.com/benchdog/schema/${name}.schema.json`)

const valid = (name, value) => {
  const validate = schema(name)
  const ok = validate(value)
  return { ok, errors: ajv.errorsText(validate.errors) }
}

describe('evaluation vectors', () => {
  for (const file of readdirSync(new URL('vectors/eval/', spec))) {
    const doc = json(`vectors/eval/${file}`)

    if (doc.schemaValid === false) {
      it(`${file} has a flag set that the schema refuses`, () => {
        assert.equal(valid('flagset', doc.flagSet).ok, false)
      })
    } else {
      it(`${file} has a valid flag set`, () => {
        const { ok, errors } = valid('flagset', doc.flagSet)
        assert.ok(ok, errors)
      })
    }

    it(`${file} has a key that matches each flag`, () => {
      for (const [key, flag] of Object.entries(doc.flagSet.flags)) assert.equal(flag.key, key)
    })

    it(`${file} has unique case names`, () => {
      const names = doc.cases.map(c => c.name)
      assert.equal(new Set(names).size, names.length)
    })
  }
})

describe('audit vectors', () => {
  const doc = json('vectors/audit.json')

  it('each sealed entry is a valid audit entry', () => {
    for (const { entry, hash } of doc.entries) {
      const { ok, errors } = valid('audit-entry', { ...entry, hash })
      assert.ok(ok, errors)
    }
  })
})

describe('observe vectors', () => {
  const observe = name => json(`vectors/observe/${name}`)

  it('events.json has a valid events file', () => {
    const { ok, errors } = valid('events', observe('events.json').schema)
    assert.ok(ok, errors)
  })

  it('redact.json and payload.json have valid rules', () => {
    for (const c of observe('redact.json').cases) {
      const { ok, errors } = valid('observe-rules', c.rules)
      assert.ok(ok, `${c.name}: ${errors}`)
    }
    for (const c of observe('payload.json').cases) {
      const { ok, errors } = valid('client-payload', c.expect)
      assert.ok(ok, `${c.name}: ${errors}`)
    }
  })

  it('each file has unique case names', () => {
    for (const file of readdirSync(new URL('vectors/observe/', spec))) {
      const names = observe(file).cases.map(c => c.name)
      assert.equal(new Set(names).size, names.length, file)
    }
  })

  it('the rules schema refuses a rule with two matchers', () =>
    assert.equal(
      valid('observe-rules', {
        redact: [{ id: 'r', keys: ['a'], pattern: 'b', action: 'drop' }],
      }).ok,
      false,
    ))
})

describe('flag schema refuses', () => {
  const refuses = flag => assert.equal(valid('flag', flag).ok, false)

  it('an unknown expression function', () =>
    refuses({ key: 'x', gates: { expression: { Eval: ['1'] } } }))
  it('an expression object with two functions', () =>
    refuses({ key: 'x', gates: { expression: { All: [true], Any: [true] } } }))
  it('an empty All', () => refuses({ key: 'x', gates: { expression: { All: [] } } }))
  it('an empty Any inside a rule', () =>
    refuses({
      key: 'x',
      rules: [{ id: 'r', expression: { Any: [] }, serve: { variation: 'on' } }],
    }))
  it('a percentage over 100', () => refuses({ key: 'x', gates: { percentageOfActors: 101 } }))
  it('a string flag without variations', () => refuses({ key: 'x', type: 'string' }))
  it('a string flag with a number value', () =>
    refuses({
      key: 'x',
      type: 'string',
      variations: [{ key: 'a', value: 1 }],
      offVariation: 'a',
      onVariation: 'a',
    }))
  it('a flag key with capitals', () => refuses({ key: 'NewCheckout' }))
  it('an unknown field', () => refuses({ key: 'x', gate: {} }))
  it('an empty owner', () => refuses({ key: 'x', owner: '' }))
  it('an owner over 200 characters', () => refuses({ key: 'x', owner: 'a'.repeat(201) }))
})

describe('flag schema accepts', () => {
  it('the smallest flag', () => assert.ok(valid('flag', { key: 'x' }).ok))
  it('an owner', () => assert.ok(valid('flag', { key: 'x', owner: 'payments@example.com' }).ok))
  it('a single argument that is not an array', () =>
    assert.ok(valid('flag', { key: 'x', gates: { expression: { Property: 'plan' } } }).ok))
})

describe('openapi.yaml', () => {
  const doc = parseYaml(readFileSync(new URL('openapi.yaml', spec), 'utf8'))

  const refs = []
  const walk = node => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') {
      if (typeof node.$ref === 'string') refs.push(node.$ref)
      Object.values(node).forEach(walk)
    }
  }
  walk(doc)

  const resolve = (root, pointer) =>
    pointer
      .split('/')
      .slice(1)
      .reduce((node, part) => node?.[part.replaceAll('~1', '/').replaceAll('~0', '~')], root)

  it('is OpenAPI 3.1 with paths', () => {
    assert.equal(doc.openapi, '3.1.0')
    assert.ok(Object.keys(doc.paths).length > 0)
  })

  it('has a target for each $ref', () => {
    assert.ok(refs.length > 0)
    for (const ref of refs) {
      const [file, pointer = ''] = ref.split('#')
      const root = file ? json(file) : doc
      assert.notEqual(resolve(root, `#${pointer}`), undefined, `${ref} has no target`)
    }
  })

  it('has a unique operationId for each operation', () => {
    const ids = Object.values(doc.paths).flatMap(item =>
      Object.values(item)
        .filter(op => op && typeof op === 'object' && 'operationId' in op)
        .map(op => op.operationId),
    )
    assert.equal(new Set(ids).size, ids.length)
  })
})
