#!/usr/bin/env node
/**
 * Check or update a Confluence Cloud page through the REST API.
 *
 * Credentials are read from Azure Key Vault using the signed-in Azure CLI
 * identity. The Basic header is built in-process and is never printed.
 */
import { AzureCliCredential } from '@azure/identity'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const API_HOST = 'api.atlassian.com'
const SITE_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.atlassian\.net$/i
const PAGE_ID_PATTERN = /^\d+$/
const CLOUD_ID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const REQUEST_TIMEOUT_MS = 30000
const HTTP_OK_MIN = 200
const HTTP_OK_MAX = 299
const KEY_VAULT_SCOPE = 'https://vault.azure.net/.default'
const VAULT_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/i
const SECRET_NAME_PATTERN = /^[a-z0-9-]{1,127}$/i

const OPTIONS = {
  mode: { type: 'string' },
  'token-type': { type: 'string' },
  'cloud-id': { type: 'string' },
  site: { type: 'string' },
  'page-id': { type: 'string' },
  'expected-title': { type: 'string' },
  'content-file': { type: 'string' },
  'expected-version': { type: 'string' },
  'vault-name': { type: 'string' },
  'email-secret': { type: 'string', default: 'CONFLUENCEEMAIL' },
  'token-secret': { type: 'string', default: 'CONFLUENCEAPITOKEN' }
}

/**
 * Retrieve the Confluence credentials without exposing secret values in output.
 * @param {Object} deps - Azure credential, fetch and parsed options
 * @returns {Promise<Object>} Confluence credentials
 */
export async function getCredentials({ credential, fetchFn, config }) {
  const vaultName = config['vault-name'] ?? ''
  const emailSecret = config['email-secret']
  const tokenSecret = config['token-secret']
  if (!VAULT_NAME_PATTERN.test(vaultName) || vaultName.includes('--')) {
    throw new Error('--vault-name must be a valid Azure Key Vault name')
  }
  if (
    !SECRET_NAME_PATTERN.test(emailSecret ?? '') ||
    !SECRET_NAME_PATTERN.test(tokenSecret ?? '')
  ) {
    throw new Error(
      'Key Vault secret names must contain only letters, numbers and hyphens'
    )
  }

  let token
  try {
    token = await credential.getToken(KEY_VAULT_SCOPE)
  } catch {
    throw new Error(
      'Azure authentication failed; check your Azure CLI sign-in and Key Vault access'
    )
  }
  if (!token?.token) {
    throw new Error('Azure authentication did not return an access token')
  }

  async function getSecret(name) {
    let response
    try {
      response = await fetchFn(
        `https://${vaultName}.vault.azure.net/secrets/${name}?api-version=7.4`,
        {
          headers: { Authorization: `Bearer ${token.token}` },
          redirect: 'manual',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        }
      )
    } catch {
      throw new Error(`Key Vault request failed for secret ${name}`)
    }
    if (response.status < HTTP_OK_MIN || response.status > HTTP_OK_MAX) {
      throw new Error(
        `Key Vault request failed for secret ${name} with HTTP ${response.status}`
      )
    }
    let secret
    try {
      secret = await response.json()
    } catch {
      throw new Error(
        `Key Vault returned an invalid response for secret ${name}`
      )
    }
    if (typeof secret.value !== 'string' || !secret.value.trim()) {
      throw new Error(`Key Vault secret ${name} is empty or invalid`)
    }
    return secret.value
  }

  return {
    email: await getSecret(emailSecret),
    token: await getSecret(tokenSecret)
  }
}

/**
 * Build and validate the page endpoint so credentials only reach a confirmed host.
 * @param {Object} config - Parsed command-line options
 * @returns {string} Page endpoint URL
 */
export function buildPageUrl(config) {
  const pageId = config['page-id']
  if (!PAGE_ID_PATTERN.test(pageId ?? '')) {
    throw new Error('--page-id must be numeric')
  }

  if (config['token-type'] === 'scoped') {
    if (!CLOUD_ID_PATTERN.test(config['cloud-id'] ?? '')) {
      throw new Error('--cloud-id must be a valid Cloud ID for scoped tokens')
    }
    return `https://${API_HOST}/ex/confluence/${config['cloud-id']}/wiki/api/v2/pages/${pageId}`
  }

  if (config['token-type'] === 'classic') {
    const site = config.site ?? ''
    if (!SITE_PATTERN.test(site)) {
      throw new Error('--site must be a bare <name>.atlassian.net host')
    }
    return `https://${site}/wiki/api/v2/pages/${pageId}`
  }

  throw new Error('--token-type must be scoped or classic')
}

function buildAuthHeader(credentials) {
  if (!credentials?.email || !credentials?.token) {
    throw new Error('Confluence credentials are missing')
  }
  const encoded = Buffer.from(
    `${credentials.email}:${credentials.token}`
  ).toString('base64')
  return `Basic ${encoded}`
}

async function request(fetchFn, url, init, authHeader) {
  let response
  try {
    response = await fetchFn(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        ...init.headers
      }
    })
  } catch {
    throw new Error('Confluence request failed; check the network connection')
  }

  if (response.status < HTTP_OK_MIN || response.status > HTTP_OK_MAX) {
    throw new Error(`Confluence request failed with HTTP ${response.status}`)
  }
  try {
    return await response.json()
  } catch {
    throw new Error('Confluence returned an invalid response')
  }
}

async function getPage(fetchFn, url, authHeader) {
  return request(fetchFn, `${url}?body-format=storage`, {}, authHeader)
}

function summarise(page) {
  return {
    id: page.id,
    title: page.title,
    status: page.status,
    version: page.version?.number
  }
}

function decodeHtmlEntities(value) {
  const namedEntities = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' '
  }

  return value.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
    (entity, decimal, hexadecimal, name) => {
      if (decimal) {
        return String.fromCodePoint(Number(decimal))
      }
      if (hexadecimal) {
        return String.fromCodePoint(Number.parseInt(hexadecimal, 16))
      }
      return namedEntities[name.toLowerCase()] ?? entity
    }
  )
}

function canonicaliseStorageHtml(value) {
  const decoded = decodeHtmlEntities(value)

  return decoded
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(\/?)([a-z][\w:-]*)([^>]*)>/gi,
      (tag, closingSlash, tagName, attributes) => {
        if (closingSlash) {
          return `</${tagName.toLowerCase()}>`
        }

        const hrefMatch =
          attributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i) ??
          attributes.match(/\bhref\s*=\s*([^\s>]+)/i)
        const href =
          typeof hrefMatch?.[2] === 'string'
            ? hrefMatch[2]
            : typeof hrefMatch?.[1] === 'string'
              ? hrefMatch[1]
              : null

        return href
          ? `<${tagName.toLowerCase()} href="${decodeHtmlEntities(href)}">`
          : `<${tagName.toLowerCase()}>`
      }
    )
    .replace(/<([^/][^>]*)\/>/g, '<$1>')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim()
}

/**
 * Read a page and return its identifying details only.
 * @param {Object} deps - fetch, credentials and config
 * @returns {Promise<Object>} Page id, title, status and version
 */
export async function checkPage({ fetchFn, credentials, config }) {
  const url = buildPageUrl(config)
  const page = await getPage(fetchFn, url, buildAuthHeader(credentials))
  return summarise(page)
}

function validateCurrentPage(current, config) {
  if (String(current.id) !== config['page-id']) {
    throw new Error('Confluence returned a different page id; update cancelled')
  }
  if (current.title !== config['expected-title']) {
    throw new Error(
      'Confluence page title does not match --expected-title; update cancelled'
    )
  }
  if (current.status !== 'current') {
    throw new Error(
      `Page is not current (status: ${current.status}); update cancelled`
    )
  }
  if (
    !Number.isInteger(current.version?.number) ||
    current.version.number < 1
  ) {
    throw new Error(
      'Confluence returned an invalid page version; update cancelled'
    )
  }
  if (typeof current.body?.storage?.value !== 'string') {
    throw new TypeError('Confluence did not return the current storage body')
  }
}

/**
 * Read the page storage body for the agent to prepare a reviewed change.
 * @param {Object} deps - fetch, credentials and config
 * @returns {Promise<Object>} Page metadata and storage body
 */
export async function readPage({ fetchFn, credentials, config }) {
  const url = buildPageUrl(config)
  const current = await getPage(fetchFn, url, buildAuthHeader(credentials))
  validateCurrentPage(current, config)
  return { ...summarise(current), body: current.body.storage.value }
}

/**
 * Replace a page body only if its version still matches the previewed version.
 * @param {Object} deps - fetch, credentials, config and the new storage-format body
 * @returns {Promise<Object>} Verified page id, title, status and version
 */
export async function applyPage({ fetchFn, credentials, config, content }) {
  const url = buildPageUrl(config)
  const authHeader = buildAuthHeader(credentials)
  const expectedVersion = Number(config['expected-version'])

  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new Error('--expected-version must be a positive integer')
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Content must not be empty')
  }

  const current = await getPage(fetchFn, url, authHeader)
  validateCurrentPage(current, config)
  if (current.version?.number !== expectedVersion) {
    throw new Error(
      `Version conflict: page is at version ${current.version?.number}, expected ${expectedVersion}; re-preview before updating`
    )
  }

  const updated = await writeAndVerifyPage({
    fetchFn,
    url,
    authHeader,
    current,
    content
  })
  return summarise(updated)
}

/**
 * Replace a page body after confirming the current page identity in the terminal.
 * @param {Object} deps - fetch, credentials, config, content and confirmation callback
 * @returns {Promise<Object>} Verified page id, title, status and version
 */
export async function publishPage({
  fetchFn,
  credentials,
  config,
  content,
  confirmFn
}) {
  const expectedTitle = config['expected-title']

  if (typeof expectedTitle !== 'string' || !expectedTitle.trim()) {
    throw new Error('--expected-title is required for publish mode')
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Content must not be empty')
  }
  if (typeof confirmFn !== 'function') {
    throw new TypeError('An interactive confirmation callback is required')
  }

  const url = buildPageUrl(config)
  const authHeader = buildAuthHeader(credentials)
  const current = await getPage(fetchFn, url, authHeader)
  validateCurrentPage(current, config)

  const confirmed = await confirmFn({
    url,
    page: summarise(current)
  })
  if (confirmed !== true) {
    throw new Error('Publish cancelled; the page was not changed')
  }

  const updated = await writeAndVerifyPage({
    fetchFn,
    url,
    authHeader,
    current,
    content
  })
  return summarise(updated)
}

async function writeAndVerifyPage({
  fetchFn,
  url,
  authHeader,
  current,
  content
}) {
  const nextVersion = current.version.number + 1
  await request(
    fetchFn,
    url,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: current.id,
        status: 'current',
        title: current.title,
        body: { representation: 'storage', value: content },
        version: { number: nextVersion }
      })
    },
    authHeader
  )

  const updated = await getPage(fetchFn, url, authHeader)
  const verified =
    updated.id === current.id &&
    updated.title === current.title &&
    updated.status === 'current' &&
    updated.version?.number === nextVersion &&
    canonicaliseStorageHtml(updated.body?.storage?.value ?? '') ===
      canonicaliseStorageHtml(content)
  if (!verified) {
    throw new Error('Update could not be verified; check the page manually')
  }
  return updated
}

async function confirmPublish({ url, page }) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Publish mode requires an interactive terminal')
  }

  console.log(
    JSON.stringify(
      {
        target: url,
        ...page
      },
      null,
      2
    )
  )

  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout
  })
  try {
    const answer = await terminal.question(
      'Type PUBLISH to replace the entire page body: '
    )
    return answer === 'PUBLISH'
  } finally {
    terminal.close()
  }
}

async function main() {
  const { values } = parseArgs({ options: OPTIONS })
  if (!['check', 'read', 'apply', 'publish'].includes(values.mode)) {
    throw new Error('--mode must be check, read, apply or publish')
  }
  buildPageUrl(values)
  const credentials = await getCredentials({
    credential: new AzureCliCredential(),
    fetchFn: fetch,
    config: values
  })
  const deps = { fetchFn: fetch, credentials, config: values }

  if (values.mode === 'check') {
    return checkPage(deps)
  } else if (values.mode === 'read') {
    return readPage(deps)
  } else if (values.mode === 'apply') {
    const content = await readFile(values['content-file'], 'utf8')
    return applyPage({ ...deps, content })
  } else if (values.mode === 'publish') {
    const content = await readFile(values['content-file'], 'utf8')
    return publishPage({ ...deps, content, confirmFn: confirmPublish })
  } else {
    throw new Error('--mode must be check, read, apply or publish')
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    console.log(JSON.stringify(await main(), null, 2))
  } catch (error) {
    console.error(`Error: ${error.message}`)
    process.exitCode = 1
  }
}
