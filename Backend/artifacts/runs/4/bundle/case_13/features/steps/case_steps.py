from behave import given, when, then
from playwright.sync_api import expect

@given('I am on the page')
def step_open_page(context):
    context.po.open()

@when("I click the 'Cart' link")
def step_click_cart_link(context):
    context.po.cart_link.click()

@then("I should be on the 'Cart' page with the URL 'https://automationexercise.com/view_cart'")
def step_check_cart_page_url(context):
    expect(context.page).to_have_url('https://automationexercise.com/view_cart')
