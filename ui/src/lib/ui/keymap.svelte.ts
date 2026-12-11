let linuxSuper = $state(false);

export function setLinuxSuper(on: boolean): void {
  linuxSuper = on;
}

export function macKeymap(platform: 'macos' | 'linux'): boolean {
  return platform === 'macos' || linuxSuper;
}
