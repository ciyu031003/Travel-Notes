import { describe, it, expect } from 'vitest'
import { albumArchiveDeepLink, albumDeepLink, readAlbumViewDeepLink, readBookKeyFromUrl } from '@/lib/album-deep-link'

describe('albumDeepLink', () => {
  it('构造 /album?book=<编码后的 key>', () => {
    expect(albumDeepLink('hangzhou-2024')).toBe('/album?book=hangzhou-2024')
    expect(albumDeepLink('北京&西安')).toBe(
      '/album?book=' + encodeURIComponent('北京&西安'),
    )
  })
})

describe('readBookKeyFromUrl', () => {
  it('解析 ?book= 参数', () => {
    expect(readBookKeyFromUrl('/album?book=hangzhou-2024')).toBe('hangzhou-2024')
    expect(readBookKeyFromUrl('/album?book=hangzhou-2024&page=2')).toBe('hangzhou-2024')
    const encoded = encodeURIComponent('北京&西安')
    expect(readBookKeyFromUrl(`/album?book=${encoded}`)).toBe('北京&西安')
  })

  it('无参数/空输入返回 null', () => {
    expect(readBookKeyFromUrl('')).toBeNull()
    expect(readBookKeyFromUrl('/album')).toBeNull()
    expect(readBookKeyFromUrl('/album?page=2')).toBeNull()
  })

  it('URLSearchParams 构造失败时返回 null', () => {
    expect(readBookKeyFromUrl('\u0000')).toBeNull()
  })
})
describe('readAlbumViewDeepLink', () => {
  it('解析 mode / city / archive / book', () => {
    expect(readAlbumViewDeepLink('?mode=pixel')).toEqual({ bookKey: null, mode: 'pixel', city: null, archive: false })
    expect(readAlbumViewDeepLink('?mode=space&book=abc')).toEqual({ bookKey: 'abc', mode: 'space', city: null, archive: false })
    expect(readAlbumViewDeepLink('?city=' + encodeURIComponent('大理') + '&archive=1')).toEqual({
      bookKey: null,
      mode: null,
      city: '大理',
      archive: true,
    })
  })

  it('非法 mode 归零（只有三个模式合法）', () => {
    expect(readAlbumViewDeepLink('?mode=galaxy').mode).toBeNull()
    expect(readAlbumViewDeepLink('?mode=pixel').mode).toBe('pixel')
    expect(readAlbumViewDeepLink('?mode=BOOK').mode).toBeNull()
  })

  it('archive 只认 1；city 空白归零', () => {
    expect(readAlbumViewDeepLink('?archive=0').archive).toBe(false)
    expect(readAlbumViewDeepLink('?archive=true').archive).toBe(false)
    expect(readAlbumViewDeepLink('?city=%20').city).toBeNull()
  })

  it('空输入返回全空', () => {
    expect(readAlbumViewDeepLink('')).toEqual({ bookKey: null, mode: null, city: null, archive: false })
  })
})

describe('albumArchiveDeepLink', () => {
  it('构造直达档案的深链（城市名编码）', () => {
    expect(albumArchiveDeepLink('大理')).toBe('/album?city=' + encodeURIComponent('大理') + '&archive=1')
  })
})
