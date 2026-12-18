import React from 'react';
import { StyleSheet, View } from 'react-native';
import Video from 'react-native-video';

const STILL_VIDEO = require('../assets/videos/Still.mp4');
const TALKING_VIDEO = require('../assets/videos/Talking.mp4');
const THINKING_VIDEO = require('../assets/videos/Thinking.mp4');

/**
 * Renders only the active animation video in foreground mode.
 * Reuses a single Video surface (no key={state} remount) to prevent MediaCodec/ExoPlayer OOM crashes.
 * When isBackgroundMode is true, the video is completely unmounted to release decoders and save battery.
 */
export default function AriaVideoStage({ state = 'still', isBackgroundMode = false }) {
  if (isBackgroundMode) {
    return <View style={styles.container} />;
  }

  const activeSource =
    state === 'talking'
      ? TALKING_VIDEO
      : state === 'thinking'
      ? THINKING_VIDEO
      : STILL_VIDEO;

  return (
    <View style={styles.container} pointerEvents="none">
      <Video
        source={activeSource}
        style={styles.video}
        resizeMode="cover"
        repeat={true}
        muted={true}
        paused={false}
        playInBackground={false}
        playWhenInactive={false}
        ignoreSilentSwitch="obey"
        bufferConfig={{
          minBufferMs: 1500,
          maxBufferMs: 5000,
          bufferForPlaybackMs: 500,
          bufferForPlaybackAfterRebufferMs: 1000,
        }}
        onError={(err) => {
          console.warn('[AriaVideoStage] Playback error:', err);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#060A18',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
});
