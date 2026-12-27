<template>
  <div class="app">
    <main class="main-content">
      <NuxtPage />
    </main>
  </div>
</template>

<script setup>
</script>

<style>
.app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}

.main-content {
  flex: 1;
  position: relative;
}
</style>
