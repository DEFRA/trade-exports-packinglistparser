import { describe, expect, it, vi } from 'vitest'
import {
  applyPage,
  buildPageUrl,
  checkPage,
  getCredentials,
  publishPage,
  readPage
} from './confluence-update-page.js'

const CLOUD_ID = '1786230e-8814-4465-a89e-8dada39293cd'
const credentials = { email: 'a@example.invalid', token: 't' }
const CONTENT = '<h2>A</h2><table><tbody><tr><td>1</td></tr></tbody></table>'
const config = {
  'token-type': 'scoped',
  'cloud-id': CLOUD_ID,
  'page-id': '123',
  'expected-version': '4',
  'expected-title': 'Title'
}
const publishConfig = {
  ...config,
  'expected-title': 'Title'
}

function page(version, value = 'old') {
  return {
    id: '123',
    title: 'Title',
    status: 'current',
    version: { number: version },
    body: { storage: { value } }
  }
}

function reply(body, status = 200) {
  return { status, json: async () => body }
}

describe('getCredentials', () => {
  const vaultConfig = {
    'vault-name': 'example-vault',
    'email-secret': 'email',
    'token-secret': 'api-token'
  }

  it('retrieves both secrets using the Azure token without following redirects', async () => {
    const credential = {
      getToken: vi.fn().mockResolvedValue({ token: 'azure-token' })
    }
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply({ value: 'user@example.invalid' }))
      .mockResolvedValueOnce(reply({ value: 'confluence-token' }))

    await expect(
      getCredentials({ credential, fetchFn, config: vaultConfig })
    ).resolves.toEqual({
      email: 'user@example.invalid',
      token: 'confluence-token'
    })
    expect(credential.getToken).toHaveBeenCalledWith(
      'https://vault.azure.net/.default'
    )
    expect(fetchFn.mock.calls[0][0]).toBe(
      'https://example-vault.vault.azure.net/secrets/email?api-version=7.4'
    )
    expect(fetchFn.mock.calls[0][1].redirect).toBe('manual')
    expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe(
      'Bearer azure-token'
    )
  })

  it('rejects invalid vault and secret names before authentication', async () => {
    const credential = { getToken: vi.fn() }
    const fetchFn = vi.fn()
    await expect(
      getCredentials({
        credential,
        fetchFn,
        config: { ...vaultConfig, 'vault-name': 'bad.example.com' }
      })
    ).rejects.toThrow('--vault-name')
    await expect(
      getCredentials({
        credential,
        fetchFn,
        config: { ...vaultConfig, 'token-secret': '../secret' }
      })
    ).rejects.toThrow('secret names')
    expect(credential.getToken).not.toHaveBeenCalled()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('does not expose Azure errors or secret response bodies', async () => {
    const credential = {
      getToken: vi.fn().mockRejectedValue(new Error('sensitive token'))
    }
    await expect(
      getCredentials({ credential, fetchFn: vi.fn(), config: vaultConfig })
    ).rejects.toThrow('Azure authentication failed')

    credential.getToken.mockResolvedValue({ token: 'azure-token' })
    const fetchFn = vi
      .fn()
      .mockResolvedValue(reply({ value: 'sensitive token' }, 403))
    await expect(
      getCredentials({ credential, fetchFn, config: vaultConfig })
    ).rejects.toThrow('HTTP 403')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('rejects empty secret values', async () => {
    const credential = {
      getToken: vi.fn().mockResolvedValue({ token: 'azure-token' })
    }
    const fetchFn = vi.fn().mockResolvedValue(reply({ value: '' }))
    await expect(
      getCredentials({ credential, fetchFn, config: vaultConfig })
    ).rejects.toThrow('empty or invalid')
  })
})

describe('buildPageUrl', () => {
  it('uses api.atlassian.com for scoped tokens', () => {
    expect(buildPageUrl(config)).toBe(
      `https://api.atlassian.com/ex/confluence/${CLOUD_ID}/wiki/api/v2/pages/123`
    )
  })

  it('rejects non-Atlassian sites and malformed ids', () => {
    expect(() =>
      buildPageUrl({
        'token-type': 'classic',
        site: 'evil.example.com',
        'page-id': '1'
      })
    ).toThrow('--site')
    expect(() => buildPageUrl({ ...config, 'page-id': '1/../2' })).toThrow(
      '--page-id'
    )
    expect(() =>
      buildPageUrl({
        'token-type': 'classic',
        site: 'evil.example.com?site.atlassian.net',
        'page-id': '1'
      })
    ).toThrow('--site')
  })
})

describe('checkPage', () => {
  it('returns only identifying details and never the body', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply(page(4)))

    const result = await checkPage({ fetchFn, credentials, config })

    expect(result).toEqual({
      id: '123',
      title: 'Title',
      status: 'current',
      version: 4
    })
    expect(fetchFn.mock.calls[0][1].redirect).toBe('manual')
  })

  it('fails without credentials', async () => {
    await expect(
      checkPage({ fetchFn: vi.fn(), credentials: {}, config })
    ).rejects.toThrow('credentials are missing')
  })

  describe('readPage', () => {
    it('returns the storage body after checking the page identity', async () => {
      const fetchFn = vi.fn().mockResolvedValue(reply(page(4)))
      await expect(readPage({ fetchFn, credentials, config })).resolves.toEqual(
        {
          id: '123',
          title: 'Title',
          status: 'current',
          version: 4,
          body: 'old'
        }
      )
    })

    it('rejects a page with a different title', async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValue(reply({ ...page(4), title: 'Other' }))
      await expect(readPage({ fetchFn, credentials, config })).rejects.toThrow(
        'does not match'
      )
    })
  })

  it('reports HTTP failures without the response body', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply({ secret: 'x' }, 404))

    await expect(checkPage({ fetchFn, credentials, config })).rejects.toThrow(
      'HTTP 404'
    )
  })

  it('does not expose errors containing response content or credentials', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('sensitive token'))
    await expect(checkPage({ fetchFn, credentials, config })).rejects.toThrow(
      'Confluence request failed; check the network connection'
    )

    fetchFn.mockResolvedValue({
      status: 200,
      json: vi.fn().mockRejectedValue(new Error('sensitive page content'))
    })
    await expect(checkPage({ fetchFn, credentials, config })).rejects.toThrow(
      'Confluence returned an invalid response'
    )
  })
})

describe('applyPage', () => {
  it('refuses to overwrite when the version has changed', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply(page(5)))

    await expect(
      applyPage({ fetchFn, credentials, config, content: 'new' })
    ).rejects.toThrow('Version conflict')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('publishes version + 1 and verifies the result', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply(page(4)))
      .mockResolvedValueOnce(reply(page(5, CONTENT)))
      .mockResolvedValueOnce(reply(page(5, CONTENT)))

    const result = await applyPage({
      fetchFn,
      credentials,
      config,
      content: CONTENT
    })

    const put = JSON.parse(fetchFn.mock.calls[1][1].body)
    expect(put.version.number).toBe(5)
    expect(put.title).toBe('Title')
    expect(result.version).toBe(5)
  })

  it('accepts Confluence markup and entity normalisation', async () => {
    const normalised =
      '<h2 local-id="1">A &amp; B</h2>\n<table class="x"><tbody><tr><td>1</td></tr></tbody></table>'
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply(page(4)))
      .mockResolvedValueOnce(reply(page(5)))
      .mockResolvedValueOnce(reply(page(5, normalised)))

    await expect(
      applyPage({
        fetchFn,
        credentials,
        config,
        content:
          '<h2>A & B</h2><table><tbody><tr><td>1</td></tr></tbody></table>'
      })
    ).resolves.toMatchObject({ version: 5 })
  })

  it('does not write a page with a different identity', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply({ ...page(4), id: '456' }))
    await expect(
      applyPage({ fetchFn, credentials, config, content: CONTENT })
    ).rejects.toThrow('different page id')
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('reports an unverified update', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply(page(4)))
      .mockResolvedValueOnce(reply(page(5)))
      .mockResolvedValueOnce(reply(page(5, '<p>different</p>')))

    await expect(
      applyPage({ fetchFn, credentials, config, content: CONTENT })
    ).rejects.toThrow('could not be verified')
  })
})

describe('publishPage', () => {
  it('checks page identity, asks for confirmation, publishes and verifies', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply(page(4)))
      .mockResolvedValueOnce(reply({}))
      .mockResolvedValueOnce(reply(page(5, CONTENT)))
    const confirmFn = vi.fn().mockResolvedValue(true)

    const result = await publishPage({
      fetchFn,
      credentials,
      config: publishConfig,
      content: CONTENT,
      confirmFn
    })

    expect(confirmFn).toHaveBeenCalledWith({
      url: buildPageUrl(config),
      page: { id: '123', title: 'Title', status: 'current', version: 4 }
    })
    const put = JSON.parse(fetchFn.mock.calls[1][1].body)
    expect(put.version.number).toBe(5)
    expect(put.title).toBe('Title')
    expect(fetchFn).toHaveBeenCalledTimes(3)
    expect(result.version).toBe(5)
  })

  it.each([
    [
      'title',
      { ...page(4), title: 'Different title' },
      'does not match --expected-title'
    ],
    ['id', { ...page(4), id: '456' }, 'different page id'],
    ['status', { ...page(4), status: 'draft' }, 'not current'],
    [
      'storage body',
      { ...page(4), body: undefined },
      'did not return the current storage body'
    ]
  ])(
    'does not publish when the current page %s is invalid',
    async (_name, current, error) => {
      const fetchFn = vi.fn().mockResolvedValue(reply(current))
      const confirmFn = vi.fn()

      await expect(
        publishPage({
          fetchFn,
          credentials,
          config: publishConfig,
          content: CONTENT,
          confirmFn
        })
      ).rejects.toThrow(error)

      expect(confirmFn).not.toHaveBeenCalled()
      expect(fetchFn).toHaveBeenCalledTimes(1)
    }
  )

  it('does not retry a publish rejected by a concurrent page update', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(reply(page(4)))
      .mockResolvedValueOnce(reply({ message: 'conflict' }, 409))
    const confirmFn = vi.fn().mockResolvedValue(true)

    await expect(
      publishPage({
        fetchFn,
        credentials,
        config: publishConfig,
        content: CONTENT,
        confirmFn
      })
    ).rejects.toThrow('HTTP 409')

    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('does not publish if terminal confirmation is declined', async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply(page(4)))
    const confirmFn = vi.fn().mockResolvedValue(false)

    await expect(
      publishPage({
        fetchFn,
        credentials,
        config: publishConfig,
        content: CONTENT,
        confirmFn
      })
    ).rejects.toThrow('Publish cancelled')

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('rejects empty replacement content before requesting the page', async () => {
    const fetchFn = vi.fn()

    await expect(
      publishPage({
        fetchFn,
        credentials,
        config: publishConfig,
        content: '  ',
        confirmFn: vi.fn()
      })
    ).rejects.toThrow('Content must not be empty')

    expect(fetchFn).not.toHaveBeenCalled()
  })
})
