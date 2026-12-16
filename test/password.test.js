import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const md5 = value => createHash('md5').update(value).digest('hex')
const tripleMd5 = value => md5(md5(md5(value)))

test('legacy Sun-Panel default password hash remains compatible', () => {
  assert.equal(tripleMd5('12345678'), '579646aad11fae4dd295812fb4526245')
})
