import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      redirect: '/projects',
    },
    {
      path: '/projects',
      name: 'projects',
      component: () => import('@/views/ProjectListView.vue'),
    },
    {
      path: '/annotate/:docId/:pageIdx',
      name: 'annotate',
      component: () => import('@/views/AnnotateView.vue'),
      props: true,
    },
    {
      path: '/annotate/:docId',
      name: 'annotate-doc',
      redirect: (to) => ({ name: 'annotate', params: { docId: to.params.docId, pageIdx: '0' } }),
    },
    {
      path: '/review/:docId/:pageIdx',
      name: 'review',
      component: () => import('@/views/VisualizationView.vue'),
      props: true,
    },
  ],
})

export default router
