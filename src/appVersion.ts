/** The app's version as package.json has it ("1.3.1"); empty where the build did not inject it. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''
