import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Home } from '../Home'
import { useSceneStore } from '../sceneStore'
import { APP_VERSION } from '../../appVersion'

describe('Home version', () => {
  beforeEach(() => {
    useSceneStore.setState({ current: 'home' })
    window.api = {
      session: { start: vi.fn(), recordEntry: vi.fn(), listLeaderboard: vi.fn() },
      getAppInfo: vi.fn().mockResolvedValue({ platform: 'darwin' }),
      onPong: vi.fn().mockReturnValue(() => {}),
    } as unknown as Window['api']
  })

  it('shows the app version, quietly, in the bottom right corner', () => {
    render(<Home />)
    const version = screen.getByTestId('home-version')
    expect(version).toHaveTextContent(/^v\d+\.\d+\.\d+/)
    expect(version).toHaveTextContent(`v${APP_VERSION}`)
    expect(version.className).toContain('bottom-4')
    expect(version.className).toContain('right-6')
    expect(version.className).toContain('opacity-60')
  })

  it('is not a button, so the menu still has its three', () => {
    render(<Home />)
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })
})
