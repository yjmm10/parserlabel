<script setup lang="ts">
import { RouterView } from 'vue-router'
import AppHeader from '@/components/layout/AppHeader.vue'
import ShortcutHelp from '@/components/common/ShortcutHelp.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<template>
  <div class="pl-app">
    <AppHeader />
    <main class="pl-main">
      <RouterView v-slot="{ Component }">
        <Transition name="route-fade" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
    <ShortcutHelp v-model="ui.showShortcutHelp" />
  </div>
</template>
