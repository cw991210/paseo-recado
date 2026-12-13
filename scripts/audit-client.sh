#!/bin/sh
# Client code runs on iOS and Android too: no DOM, no HTML elements. client/web.ts is the one
# web-only module and gates every export on Platform.OS. Prints offending lines and fails.
hits=$(grep -rnE 'document\.|window\.|localStorage|navigator\.|<(div|span|p|a|button|input|textarea|select|option|form|label|img|svg|path|canvas|video|audio|ul|ol|li|h[1-6]|table|thead|tbody|tr|td|th|section|article|header|footer|main|nav|aside|pre|code|strong|em|br|hr)[ />]|</[a-z]+>|className=|onClick=' client/ index.client.tsx | grep -v '^client/web\.ts:')
if [ -n "$hits" ]; then
  echo "$hits"
  exit 1
fi
